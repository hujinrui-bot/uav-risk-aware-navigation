import argparse
import json
from pathlib import Path

from .experiment import TrainConfig, aggregate, evaluate, save_json, study, train
from .safety import FilterConfig


def main():
    parser = argparse.ArgumentParser(description="航迹卫士 RiskNav：可复现训练与配对消融评估")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("train", "study"):
        command = commands.add_parser(name, help="训练单策略" if name == "train" else "运行完整消融实验")
        command.add_argument("--out", type=Path, required=True)
        command.add_argument("--timesteps", type=int, default=8192)
        command.add_argument("--rollout-steps", type=int, default=512)
        command.add_argument("--batch-size", type=int, default=64)
        command.add_argument("--epochs", type=int, default=4)
        command.add_argument("--threads", type=int, default=1)
        command.add_argument("--checkpoint-freq", type=int, default=2048)
        if name == "train":
            command.add_argument("--mode", choices=("baseline", "risk"), default="baseline")
            command.add_argument("--seed", type=int, default=0)
        else:
            command.add_argument("--seeds", type=int, nargs="+", default=[0, 1, 2])
            command.add_argument("--eval-start", type=int, default=10000)
            command.add_argument("--episodes", type=int, default=20)
    evaluation = commands.add_parser("evaluate", help="从同一保存策略进行固定种子评估")
    evaluation.add_argument("--run", type=Path, required=True)
    evaluation.add_argument("--out", type=Path, required=True)
    evaluation.add_argument("--shield", action="store_true")
    evaluation.add_argument("--eval-start", type=int, default=10000)
    evaluation.add_argument("--episodes", type=int, default=20)
    for command in (evaluation, commands.choices["study"]):
        command.add_argument("--horizon", type=int, default=8)
        command.add_argument("--candidates", type=int, default=41)
        command.add_argument("--margin", type=float, default=150.)
    summary = commands.add_parser("summarize", help="按训练种子重新汇总逐回合结果")
    summary.add_argument("--episodes", type=Path, required=True)
    summary.add_argument("--out", type=Path, required=True)
    plotting = commands.add_parser("report", help="从实验结果重新生成图表")
    plotting.add_argument("--study", type=Path, required=True)
    exporting = commands.add_parser("export", help="导出无本机路径和模型文件的可公开结果")
    exporting.add_argument("--study", type=Path, required=True)
    exporting.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.command in ("train", "study"):
        config = TrainConfig(mode=getattr(args, "mode", "baseline"), seed=getattr(args, "seed", 0),
                             timesteps=args.timesteps, rollout_steps=args.rollout_steps,
                             batch_size=args.batch_size, epochs=args.epochs, threads=args.threads,
                             checkpoint_freq=args.checkpoint_freq)
        if args.command == "train":
            train(args.out, config)
        else:
            if args.episodes < 1:
                parser.error("--episodes 必须大于 0")
            study(args.out, config, args.seeds, list(range(args.eval_start, args.eval_start + args.episodes)),
                  FilterConfig(args.horizon, args.candidates, args.margin))
    elif args.command == "evaluate":
        if args.episodes < 1:
            parser.error("--episodes 必须大于 0")
        evaluate(args.run, args.out, list(range(args.eval_start, args.eval_start + args.episodes)),
                 shield=args.shield, filter_config=FilterConfig(args.horizon, args.candidates, args.margin))
    elif args.command == "report":
        from .report import report
        report(args.study)
    elif args.command == "export":
        from .export import export_results
        export_results(args.study, args.out)
    else:
        save_json(args.out, aggregate(json.loads(args.episodes.read_text(encoding="utf-8"))))


if __name__ == "__main__":
    main()
