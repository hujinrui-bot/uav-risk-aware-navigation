# 无人机动态避障与路径规划

**在密林和住宅楼之间连续飞行时，换到身后的目标，策略能否及时转向、避免碰撞并最终到达？**

[实时点选 · 蛇山北街巷](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=survey) · [密集住宅 · 房屋穿梭](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=homes) · [高密住宅 · 穿巷](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=dense) · [错落里弄](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=courts) · [楼群与门洞](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=lanes) · [树林](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=tower) · [连续录像](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#homes)

[![蛇山北巷道，右下角是同一仿真世界的实时地图](docs/videos/survey.jpg)](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#survey)

**这是三维闭环仿真，不是真机航拍。** 每 0.1 秒重新观测、推理并发出三轴速度请求；60 Hz 积分更新位置、速度、姿态和碰撞。网页不读取录像或历史轨迹来控制飞行。全保护模式中，A* 规划静态路线，PPO 控制局部速度与方向，预测过滤器可能改写动作。独立策略和几何方法均可切换。这里不声称从图像端到端学会了路线规划。

## 现场演示

1. 在电脑用 Edge / Chrome 打开上面的实时入口，或完整下载仓库后双击 [docs/index.html](docs/index.html)。无需账号、后台服务或 Python，离线时保留整个 `docs` 目录。建议打开浏览器硬件加速。录像与交互是两个独立页面。
2. 在右侧俯视图点一处空隙，或按“开始飞行”前往默认目标。可滚轮缩放、拖动地图，飞行中随时重新点选。黄色是当前目的地，青色是已飞航迹。点入建筑或安全余量不足时保留原目标。碰撞后停止，须明确重置。
3. 关闭“连续巡航”可在到达后停下；开启时完成一个目标后再抽取新目标。到达阈值是三维距离 ≤ 1.6 m 且速率 ≤ 2.5 m/s。最后一次更改目标后 65 秒未到达算超时。更换场景或布局会开新任务，换点不会重置位置、速度或时钟。
4. “飞行详情”显示实时统计、净空曲线、干预分段、传感器扇区以及策略请求与实际执行的差别，可导出 JSON。“复跑实验”可挑选同一地图、任务、速度和种子重新计算，包括碰撞、超时案例；手动接管试题后退出归档比对。

| 试验区域 | 实际结构 | 连续录像 |
|---|---|---|
| [蛇山北 · 地图巷道](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=survey) | 一张已查看的公开地图，104 个建筑轮廓、支巷与行人，4 组起终点 | [100 秒，三次改点](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#survey) |
| [武昌街坊 · 楼群](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=lanes) | 61–72 栋，5–9 个可通行门洞、庭院、横穿障碍 | [100 秒，穿门洞](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#housing) |
| [错落里弄 · 支巷](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=courts) | 67–102 栋，错位楼行、侧巷、庭树，7–9 个动态对象 | [12 种交互布局](city/live/courts.mjs) |
| [高密住宅 · 穿巷](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=dense) | 97–120 栋；部分宽楼拆为双楼体与 3.15 m 楼间巷，共用实际碰撞几何 | [100 秒连续飞行](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#dense) · [12 种密度布局](city/live/courts-plus.mjs) |
| [密集住宅 · 房屋穿梭](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=homes) | 123–136 栋；29–67 个 3.15 m 楼间开口，二维地图、渲染和碰撞共用建筑几何 | [100 秒连续飞行](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#homes) · [1,440 回合独立评估](reports/fpv/homes/README.md) |
| [黄鹤楼 · 林地](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=tower) | 189–257 棵树，树冠、枝干、倒木、岩石和移动障碍 | [100 秒穿林](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#woodland) · [连续十分钟](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#long) |
| [楚河汉街 · 滨水](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=han) | 商铺、摊位、雨棚、行人、码头 | [100 秒](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#waterfront) |
| [光谷广场 · 环岛](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=plaza) | 环岛分流、中心构筑物、动态车辆 | [100 秒](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#roundabout) |
| [光谷天地 · 商街](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=tiandi) | 立柱、跨街连桥、可中途封闭的车道 | [100 秒封路绕行](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#diversion) |

除蛇山北地图巷道外，以上各有 12 种程序化近景布局，地标名表示场景主题。使用 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright) 的公开轮廓和部分道路，数据经 OpenFreeMap / OpenMapTiles 提取；楼高、立面、交通、植物与天气是模拟。**不是武汉实景扫描。** [资料、参考论文、软件及素材许可](city/REFERENCES.md)

## 三维实验

[训练与重跑说明](city/README.md) · [实验协议](city/live/PROTOCOL.md) · [三种子权重](models/live/fpv-4) · [训练曲线](reports/fpv/training.png) · [逐次干预](reports/fpv/local/interventions.json.gz) · [影片核验](reports/fpv/films)

五类街区采用 50 张地图（每类 10 张），每图 4 个任务 × 3 档限速，共 600 题。学习方法分别训练 3 个种子，几何方法不重复计数。下表列出 [13,200 回合对照](reports/fpv/local/README.md)中的五个组；全部八组另含无历史、仅过滤和原版仅引导。平均最低净空按回合计算，改写率按决策加权。

| 方法 | 到达 | 碰撞 | 超时 | 平均最低净空 | 改写率 |
|---|---:|---:|---:|---:|---:|
| 几何引导与过滤 | 600/600 | 0 | 0 | 0.92 m | 6.92% |
| 原版裸 PPO | 874/1,800 | 590 | 336 | 0.69 m | 不启用 |
| 原版 PPO + 引导及过滤 | 1,797/1,800 | 1 | 2 | 1.17 m | 20.27% |
| 专项 PPO + 引导 | 1,743/1,800 | 55 | 2 | 1.07 m | 不启用 |
| 专项 PPO + 引导及过滤 | 1,800/1,800 | 0 | 0 | 1.16 m | 7.85% |

- **改进来自哪里？** 武昌街坊的 360 回合里，在相同引导、关掉过滤的情况下，原策略 19 次到达，楼群专项训练后 352 次到达。加上过滤后，专项组 360 次到达，但仍有约 15.4% 的请求被替换。上述几何对照也全部到达，不能据此宣布学习方法整体更优。一次重复几何试验的连续量未完全复现，见[保留的差异](reports/fpv/audit/repeat.json)。
- **楼群越密，干预越多吗？** 另在[蛇山北单图压力测试](reports/fpv/survey/README.md)中，5、8、11 m/s 档的实际平均速度分别为 4.41、6.00、6.67 m/s，自动改写率分别约为 10.9%、25.9%、42.5%。这是同一地图内速度与干预的关系，不能用来估计所有城市的风险。无全局引导、无过滤的原版模型 0/288 到达。
- **录像怎么看？** 连续录像由同一物理和策略按固定 1/60 秒步长逐帧导出，未经拼接或倍速播放。100 秒的网页副本为 720p60，十分钟为 540p60；1080p60 原片可在本地重新录制。长测中到时仍在飞行不等于最后一个目标已到达。早期[长测记录](reports/fpv/missions)中有一次环岛碰撞，未用成功片段替换。
- **边界。** 球形机体、有限加速度、惯性与执行延迟、姿态响应及扰动并不等于真实旋翼动力学。仿真测距、地图和带身份的动态目标记录不等于机载视觉和定位。三维结果不与下方二维结果合并。没有实际飞行安全保证。
- **新住宅布局的迁移测试。** 12 张独立生成的住宅地图、4 类任务和 3 档限速中，裸 PPO 为 0/432 到达，PPO 加路线引导为 423/432，加入安全过滤后为 432/432；几何路线加相同安全过滤为 144/144。受保护 PPO 的动作改写率为 16.46%。现有结果显示组合系统在这组仿真任务中可运行，尚无证据表明 PPO 单独优于几何方法。见[完整协议、分项统计和复现步骤](reports/fpv/homes/README.md)。

## 二维研究与 ROS

<details>
<summary>展开二维 840 回合实验、配对统计、训练与只读实测数据说明</summary>

**当学习策略提出不安全的转向时，短期几何过滤能否在减少碰撞的同时保持到达率？**

[互动回放](https://hujinrui-bot.github.io/uav-risk-aware-navigation/lab.html) · [实验协议](docs/QUALITY_V2_PROTOCOL.md) · [完整结果](docs/QUALITY_V2_RESULTS.md) · [运行与核查](docs/实际使用与核查.md) · [逐回合记录](docs/results/quality-v2/episodes.json)

**实测数据与 ROS 接口**：[两条 EuRoC 飞行记录回放](https://hujinrui-bot.github.io/uav-risk-aware-navigation/telemetry.html) · [接入与复现](docs/ROS.md) · [原始采样统计](docs/results/telemetry/summary.json)。轨迹来自 ETH Zurich 的第三方飞行实验。本项目验证了只读消息处理和运动外推，未把 PPO 或动作过滤器部署到真机。下方 840 回合仍全部为仿真。

![同一地图及模型下，原策略发生碰撞而加入过滤后到达](docs/运行回放.gif)

图中是**已选取的解释案例**，不是随机成功率估计。评估地图 40005、基础状态模型 0：原策略第 88 步硬碰撞；加入过滤后干预 39 步，第 234 步到达。切换同一地图的模型 1，过滤后却在第 400 步超时；地图 40025 的模型 2 过滤后仍碰撞。页面可以暂停、逐帧查看、拖动时间轴、跳到首次干预或最小扫掠净空。另有 9 条固定首场景轨迹，完整评估的统计不按图中案例筛选。

## 主要发现

用两种观测各训练 3 个近端策略优化模型，每个 65,536 步，共 393,216 步。对 40 张未用于训练的新地图，3 组几何控制各执行 40 次，6 组学习控制各执行 120 次，合计 840 回合。

| 方法 | 到达 | 硬碰撞 | 越界 | 超时 |
|---|---:|---:|---:|---:|
| 目标直指 | 8/40 | 32 | 0 | 0 |
| 静态路线跟踪 | 17/40 | 23 | 0 | 0 |
| 纯几何路线预测控制 | 37/40 | 3 | 0 | 0 |
| 基础观测策略 | 58/120 | 46 | 15 | 1 |
| 基础策略＋动作过滤 | 111/120 | 1 | 0 | 8 |
| 基础策略＋路线引导 | 111/120 | 9 | 0 | 0 |
| 风险观测策略 | 24/120 | 76 | 18 | 2 |
| 风险策略＋动作过滤 | 86/120 | 0 | 0 | 34 |
| 风险策略＋路线引导 | 111/120 | 9 | 0 | 0 |

**同一策略、同一地图的配对结果。** 基础策略启用动作过滤后，54 对从失败变为到达，1 对从到达变为超时，另 65 对到达状态不变。差值为 +44.17 个百分点。以地图为单位重复抽样 10,000 次，保留每张地图上的全部模型和开关配对，95% 百分位区间为 +33.33 至 +55.83 个百分点。仅对已训练的三个固定模型和当前地图分布作条件解释，不把 120 回合视为 120 个独立地图。[配对转换表、各模型差值和复算误差](docs/results/paired/analysis.json)

**哪些假设没有得到支持？** 69 维风险观测本身的到达率低于 12 维基线，不能仅凭增加特征声称策略更强。风险策略加过滤的 120 回合没有硬碰撞，但仍超时 34 次。路线引导修改了约 98% 的策略动作，且纯几何方法同样达到 92.50% 到达率，没有证据表明混合方法超过纯规划器。过滤器还读取全部硬障碍，信息多于只见 5 个对象的学习器。

## ROS 里程计与运动外推

二维仿真把机头方向当作速度方向。离开这一模型，如何验证这种假设？新增的 [只读适配器](risknav/ros_bridge.py) 接收 ROS 1/2 的里程计或带时间戳的位姿，支持 ROS 1 bag 和 EuRoC 参考轨迹。按 [浙江大学 FAST 实验室 Fast-Drone-250](https://github.com/ZJU-FAST-Lab/Fast-Drone-250/tree/8ff64274b161bb829653faf5946656658e7e2c9f) 的 VINS 话题约定实现，不复刻上游飞控代码。适配器只做观测，不发布控制指令。可直接打开 [离线核验页](docs/telemetry.html)。

以相同的历史估计速度向前外推约 0.5 秒，对比参考坐标系下传感器正 X 轴的水平投影与最近水平位移方向。以下为水平位置误差中位数，越小越好：

| 第三方记录 | 位姿数 | 配对窗口数 | 沿传感器轴 | 沿最近位移 |
|---|---:|---:|---:|---:|
| V1_02_medium | 16,702 | 15,127 | 0.385 m | 0.115 m |
| MH_01_easy | 36,382 | 25,095 | 0.274 m | 0.037 m |

本次两条记录里，沿最近位移的误差更小。传感器轴不一定等于机头，固定安装角、运动状态和参考数据处理都可能影响差值。不能据此推断惯性大小或避障成功率。虚拟测试区使用原来的 `segment_clearance` 计算，未测量现场障碍物。

仅复现本节时需要 Python 和 NumPy，无需加载模型。以下命令下载并核对两份公开 CSV，生成统计和浏览器回放。也可以只用已有数据，去掉 `--download`。

```bash
python scripts/build_telemetry.py --download
python -m risknav.ros_bridge csv runs/V1_02_medium.csv --out runs/trace.json
```

## 启动与复现

只看结果可直接打开仓库中的 `docs/lab.html`，支持断网。运行新场景或训练时，使用 Python 3.11 至 3.13 独立环境。Windows 示例：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch==2.9.1 --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\python.exe -m pip install -r requirements-risknav.txt
.\.venv\Scripts\python.exe -X utf8 -m risknav.service --port 8792
```

打开 http://127.0.0.1:8792/lab.html 。本机服务可输入任意合法场景种子、修改静态圆和移动圆、选择两种控制器并重新仿真。初始画面为归档回放；点运行后才是新计算。结果在本机保存。详见[横穿实验](docs/实际使用与核查.md)。不上传个人地图或模型到第三方服务器。

激活独立环境后，复现所有评估，无需再训练：

```bash
python -X utf8 -m unittest discover -s tests -v
python -m risknav.quality --training-root models --out runs/check --phase confirmatory --episodes 40
python -m risknav.comparisons --recheck runs/check --output runs/paired --cases
python scripts/build_review.py
```

第二条实际执行 840 回合；第三条按四个键匹配归档和复算数据，忽略耗时，浮点绝对误差容许 1e-9，任何终止标签或步数差异都会报错。不同框架或硬件版本可能有数值差异。最后一条从仓库已发布记录生成只读网页。评估目录必须不存在或为空。

重新训练一个模型的例子（其他组合分别替换 `baseline/risk` 和种子 0、1、2）：

```bash
python -m risknav train --mode baseline --seed 0 --timesteps 65536 --out runs/training/baseline-seed0
python -m risknav.quality --training-root runs/training --out runs/single --phase confirmatory --modes baseline --seeds 0 --controllers ppo ppo_filter
```

`models/` 下的二维目录包含本研究训练的 6 份最终检查点、归一化统计和参数。请勿用不可信来源的模型替换，序列化模型文件只能在确认来源后加载。模型哈希核对的是一致性，而非来源认证。依赖兼容范围见 `requirements-risknav.txt`，本地实验版本见 `requirements-risknav-lock.txt`。

## 贡献与来源

研究任务和历史训练环境来自 [0324Lw/PPO-UAV-Path-Planning](https://github.com/0324Lw/PPO-UAV-Path-Planning)。本仓库包含本项目编写的仿真模块、风险状态与因果估速、动作过滤、分层规划、配对评估、实验数据及网页，不重新分发原仓库的源文件或原作者说明。上游未标注单独许可证，不推定其代码可以任意再发布。训练采用 [Stable-Baselines3](https://github.com/DLR-RM/stable-baselines3) 的 PPO；网格搜索调用 NetworkX 的 A*。本研究不声称提出这些基础算法。

模型与历史日志来自带独立随机数和补位修正的原任务实现，配置中的旧代码哈希保留原样。公开版用 `risknav/scenarios.py` 和 `risknav/simulator.py` 实现基准分布和状态转移，不依赖原仓库。用相同 6 个检查点逐条复算 840 回合，全部终止、路径、干预指标一致，仅 3 条累计奖励有不超过 2.85×10⁻¹⁴ 的差异，耗时不比较。另以归档实际转向重放 9 条完整轨迹，逐步比对坐标。复算不代表跨设备重新训练会得到相同权重。

## 仿真假设

地图为 `20000 m × 20000 m` 的二维正方形，步长 `1 s`，无人机是无体积的点，定速 `100 m/s`，动作只有偏航角速度，最大 `π/4 rad/s`。地形只参与奖励和历史可视化，没有真实高度控制。没有风、惯性、传感噪声、遮挡、通信延迟、飞行器外形或能耗模型。

默认有 4 个静态禁飞圆、2 个静态软威胁圆、1 个动态禁飞圆和 1 个动态软威胁圆。动态对象沿预设线段往返；控制器可以读取当前圆心、半径和类别，但新增观测与过滤器均不读取路线端点、巡逻相位或未来位置。当前状态是完整、精确的仿真感知，不能视为真实雷达系统。

上游场景要求起终点相距至少 20 km，初始航向指向目标；因此场景偏向长距离近对角线任务。静态布局有有限次尝试后的放置兜底，并不保证所有场景可解。进入硬禁飞区或越界结束回合；软威胁仅扣分；距目标小于 500 m 算成功；400 步截断。奖励沿用上游的前进/后退、方向、转弯、地形、威胁和终局项，训练中关闭 PBRS 与流体引导。

为保留可比性，上游的离散端点碰撞检测和动态更新顺序也保留：第一次步进的动态对象仍处于初始位置，随后按已有计数更新。随机地图的扫掠净空是独立诊断值，不改变归档终止标签。自定义地图额外用相对线段检查步间硬接触，碰撞优先于到达；其结果不并入固定评估。

## 观测定义

设地图边长为 $L$，机位为 $p$，目标为 $g$，航向为 $\psi$，速度为 $v$。

**基线 12 维**：目标的 $\|g-p\|/L$、相对方位正弦；按圆心距离最近的 5 个对象，各给圆心距离与相对方位正弦。无类型、半径、墙距离或运动信息。公开版由 `FlightArena.baseline()` 生成相同定义的输入。

**风险观测 69 维**：9 个全局值，加上按有符号边界净空 $\|c_i-p\|-r_i$ 排序的最近 5 个对象，每个对象 12 个值。

| 索引 | 内容 | 归一化/约定 |
|---|---|---|
| `0:3` | 目标距离、相对方位 sin/cos | 距离除以 $L$ |
| `3:7` | 左、右、下、上墙距离 | $x/L,(L-x)/L,y/L,(L-y)/L$ |
| `7:9` | 绝对航向 sin/cos | 帮助解释固定坐标系墙距离 |
| 每对象 `0` | 存在标记 | 有对象为 1，空槽全部为 0 |
| 每对象 `1:3` | 有符号边界净空、半径 | 除以 $L$，侵入时净空为负 |
| 每对象 `3:5` | 相对方位 sin/cos | 不再混淆前方与后方 |
| 每对象 `5:9` | 类别 one-hot | 静态硬、静态软、动态硬、动态软 |
| 每对象 `9:11` | 机体系相对速度 x/y | 除以 $2v$ |
| 每对象 `11` | 到区域边界的恒速 TTC | 截断到 60 s，再除以 60 |

维度为 $9+5\times12=69$。类型为软威胁时 TTC 表示进入威胁圆的时间，不代表硬碰撞。观测空间保留无限上下界以容纳终止时的负墙距离等状态，训练时由 `VecNormalize` 标准化并裁剪到 ±10。

对于动态对象，只用已经观察到的位置差：

$$\hat u_{i,t}=\frac{c_{i,t}-c_{i,t-1}}{\Delta t},\qquad
u^{rel}_{i,t}=\hat u_{i,t}-v[\cos\psi_t,\sin\psi_t]^T.$$

每次 reset 将动态速度估计清零；静态对象速度为零。机体系通过旋转 $R(-\psi_t)$ 得到。这是因果估计，在初始时刻、往返反转处可能不准，不能假装已知未来速度。

令 $r=c-p,w=u^{rel}$，TTC 求解：

$$\|r+tw\|^2=R^2,\quad
a=w^Tw,\ b=2r^Tw,\ c=r^Tr-R^2,\quad
t_{hit}=\frac{-b-\sqrt{b^2-4ac}}{2a}.$$

已在圆内时为 0；静止、远离、无交点或交点晚于 60 s 时记为 60 s。TTC 与最近接近时间不是同一个量。

## 可选动作过滤

过滤器只在评估时开启，两种观测的策略都可以接入。两组都在未过滤环境训练，避免把过滤带来的轨迹改变误说成策略学习改善。

原始动作 $a\in[-1,1]$ 控制 $\omega=a\omega_{max}$。预测遵循上游先转向再平移的更新：

$$\psi_{k+1}=\psi_k+a\omega_{max}\Delta t,\qquad
p_{k+1}=p_k+v\Delta t[\cos\psi_{k+1},\sin\psi_{k+1}]^T.$$

默认将原动作和均匀网格的 41 个动作作为候选；每个候选假设连续保持 8 步，动态圆心以当前估计速度外推。过滤检查全部硬对象和四面墙；软威胁保持基准奖励语义，不作为硬约束。这比策略的最近 5 个对象包含更多当前几何信息，解释结果时必须承认此差异。

对于预测的某一步，计算相对线段两端 $q_0=c_k-p_k,q_1=c_{k+1}-p_{k+1}$，而非只检查两个时刻：

$$d=q_1-q_0,\quad
\alpha^*=\operatorname{clip}_{[0,1]}\left(-\frac{q_0^Td}{d^Td}\right),\qquad
\delta=\|q_0+\alpha^*d\|-R.$$

零长度线段直接取端点距离。墙使用每条线段两端的四向净空；方形的凸性使直线段内的最小墙净空出现在端点。取所有预测步、墙和硬圆中的最小值 $C(a)$。

默认要求 $C(a)\ge150$ m。原动作满足时直接通过；否则在可行候选中选与原动作绝对差最小者。如果全部不可行，选择最小净空最大的候选，再以动作差破除平局，同时记录 `infeasible_steps`。该兜底仍可能碰撞。每步重新观察、估速和决策，不缓存预测轨迹。

**没有安全保证。** 有限候选、有限时域、恒动作假设、历史速度误差和动态对象反向运动都会破坏预测。过滤器会改变动作分布、增加超时，也可能无法阻止事故；它不是控制屏障函数或形式化安全证明。

## 学习配置与对照公平性

训练使用两层各 64 个单元的多层感知机策略和值网络，近端策略优化的采样长度 512，批次 64，每轮 4 次更新，学习率 0.0003，折扣系数 0.99，广义优势估计系数 0.95，裁剪 0.2。仅标准化观测，训练期间动作过滤关闭，评估时使用最终模型及冻结的标准化统计，策略确定性输出。两种状态改变了首层参数量，因此对照不能识别某个风险特征单独起作用。

首轮小预算实验是提出第二轮问题的背景，未与第二轮合并。第二轮按每回合干预率在模型内平均，再跨训练种子平均。终止分为到达、硬碰撞、越界与超时；软威胁穿越记录为暴露步占比。净空是离散两端的相对直线段定义；移动圆转向时存在近似误差。完整边界见[审阅指南](docs/审阅指南.md)。

</details>
