# 三维实验室：运行、证据与复现

[实时交互](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=survey) · [录像与净空曲线](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#survey) · [基准协议](live/PROTOCOL.md) · [资料与授权](REFERENCES.md) · [第三方声明](THIRD_PARTY_NOTICES.md)

新增 [密集住宅穿梭场景](https://hujinrui-bot.github.io/uav-risk-aware-navigation/?scene=homes)、[连续录像](https://hujinrui-bot.github.io/uav-risk-aware-navigation/films.html#homes)及[独立评估报告](../reports/fpv/homes/README.md)。

这是**仿真中的目标条件导航**。网页使用与评估脚本相同的动力学、观测、推理和判碰函数，训练端只在 Python 中实现 PPO 与批量样本接口。四地地标主题为人工近景，在街坊和里弄生成不同的建筑布局；蛇山北巷道另外使用公开地图轮廓。录像不参与训练或页面飞行。没有接管飞控，也没有从实拍图像端到端训练策略。

## 最短路径

- **English live view**: Non-Chinese browsers default to English on first visit. Use the language switch or open `docs/index.html?scene=homes&lang=en`. Click or tap an open spot on the target map to fly. Choose another spot to redirect the drone in flight. Blocked targets leave the current mission unchanged.
- **旋翼声**：首次交互起飞时启用 Web Audio，可用顶部扬声器静音。四个合成声源和气流噪声根据仿真速度、加速度、姿态和转向速率变化。暂停、打开详情、切到后台或任务停止时淡出。这不是实机转速测量或录音，不影响策略，也不会为已有录像配音。

- **演示者**：完整检出仓库后双击 [docs/index.html](../docs/index.html)；不能只拿走这个 HTML。浏览器需启用 JavaScript、WebGL 2、硬件加速，推荐近期桌面 Edge 或 Chrome。已内置纹理、地图和确定性推理参数，无后台、云账户或外部 API。直接点右侧地图的空隙即可起飞。再次点选不改变当前位置和动量；换布局、换场景或显式重置才开启新任务。没有路径、超时和碰撞会停止。飞行中切换网络或限速会记录事件，不能继续沿用原实验的预期成绩。
- **审阅者**：先在“复跑实验”选“街坊楼间穿行”，比较仅引导与全保护；再选“街道碰撞 · 仅过滤”。场景和任务由编号重新生成，归档只供对照结局、时间、净空与干预数。点击“飞行详情”查看原始神经动作、速度请求、执行指令、触发原因和三层扇区，下载该次 JSON。失败后日志保留到换场或手动重置。
- **录像**：打开 [docs/films.html](../docs/films.html)，可逐段选择、在净空图上定位时间、下载网页副本。橙线表示改写；最低值取 60 Hz 的实测仿真值，图中采样点只有 10 Hz。不同码率的网页视频不作论文成绩来源。
- **移动端**：地图与画面上下排布。主体验以桌面大屏为准；手机端验证了布局和点击，不代表在实体手机 GPU 上稳定达到 60 帧。
- **本机服务（可选）**：安装下文 Python 环境后，仓库根运行 `python -m risknav.service --port 8792`，打开 <http://127.0.0.1:8792/>。三维页面无需该服务；二维自定义场地需要 <http://127.0.0.1:8792/lab.html>。外部数据的只读适配见 [ROS 说明](../docs/ROS.md)。

### 演示链接

| 参数 | 运行时含义 |
|---|---|
| `?scene=tower` / `han` / `plaza` / `tiandi` | 分别为林地、滨水、环岛与可封路街区 |
| `?scene=lanes&layout=1` | 武昌街坊，架空门洞与多列庭院 |
| `?scene=courts&layout=2` | 错落里弄，有多段窄弯和穿过街巷的动态障碍 |
| `?scene=dense&layout=0` | 高密住宅巷道；约 97–120 栋，新增 3.15 m 可点击楼间巷，独立于基础评估场景 |
| `?scene=homes&layout=0` | 密集住宅穿梭；约 123–136 幢，29–67 个可点击 3.15 m 楼间开口，支持途中改点 |
| `?scene=survey&layout=0` | 蛇山北的公开地图原型，四组起终点，不是四张独立地图 |

编号从 0 开始。八类程序场景各有 12 种布局，地图轮廓类提供 4 个起终点任务。密集住宅穿梭由独立生成器在可复现里弄上拆分部分楼体，新增楼间开口；不回写原 PPO 训练和评估地图。自由目标高度是当地地面上方 3.25 m，不支持屋顶或室内导航。所有地图局部坐标都是米，不能直接上传给飞控。

## 观察、决策、执行

| 模块 | 负责 | 不负责 |
|---|---|---|
| [静态场景](live/scene.mjs)、[五区生成](live/districts.mjs)、[错位住宅](live/courts.mjs)、[住宅加密](live/courts-plus.mjs)、[密集住宅穿梭](live/courts-homes.mjs)、[公开轮廓转换](live/survey.mjs) | 位置、运动函数、地形、物理包围体与平面范围 | 提供未来无人机路径 |
| [动力学和观测](live/dynamics.mjs) | 60 Hz 积分，三轴速度跟踪、加速度和偏航限制、滚俯响应、传感误差和动态历史 | 真机电机、桨流、风洞或完整六自由度模型 |
| [路线和保护](live/navigator.mjs)、[窄巷搜索](live/alleys.mjs) | A* 提供子目标及剩余制动空间；过滤器独立检查请求 | 将搜索路径当作飞机的位置序列 |
| [交互状态](live/session.mjs)、[地图](live/drawmap.mjs)、[主入口](app.mjs) | 目标替换、暂停、切换场地、缩放与事件记录 | 为成功而隐藏卡住、时间流逝和重置 |
| [训练环境](live/rollouts.mjs)、[训练入口](live/train.py) | 64 个无渲染仿真实例向 Stable-Baselines3 提供在线采样 | 读取网页画面、历史动作或评估轨迹 |
| [渲染](live/visual.mjs)、[建筑](architecture.mjs)、[色调与反射](cinema.mjs) | Three.js 场景和机载相机、光影、湿地反射 | 提供图像特征给策略 |
| [录制](live/record.mjs)、[捕获](live/capture.mjs)、[分发](live/publish-films.mjs) | 逐物理帧导出、核对决策、全片解码、网页压缩 | 改变飞行速度、剪接或生成式补帧 |

**策略看到的量。** 4 与 4L 的观测为 72 维。0–15 是相对目标、相对速度、姿态、偏航率、离地高度和速度档；16–63 为上中下三层各 16 个扇区的近障代理；64–71 为最近动态物体的位置、尺寸、估计速度与历史标志。尺寸和目标身份来自仿真，不等同于真实雷达或视觉；不是严格的可见性光线追踪。加入噪声的是局部测距和历史估速，不能等同于完整定位误差模型。无历史版重新训练，关闭最后三维。机载画面只用于观察。主角偏航跟随运动方向，侧倾与俯仰来自加速度；弱振动按控制响应缩放。

**策略的输出。** PPO 策略均值经裁剪得到目标方向、侧向、垂向三个归一化分量。推理有固定的水平速度与制动包络、地面高度修正，再进入底层响应模型。没有把速度设置成瞬时位移。不同种子的推力响应、指令延迟及扰动变化。三档 5、8、11 m/s 限制的是水平请求，实际三维速率可短时略高。

**特权和干预。** 训练奖励可以使用目标进展、碰撞真值、最小净空、耗时、停滞和动作变化。局部专项学习期间还用几何建议及预测净空给动作打分，但进入积分器的是采样动作，不是建议速度。引导组推理时需要静态地图与定位；带保护组还使用局部静态形体、模拟动力参数以及带噪动态位置差，按恒速外推，不查询未来真实状态。裸 PPO 无全局引导和执行过滤。几何组使用相同引导与过滤，初始请求直指子目标。使用相同任务不等于所有方法拥有相同信息。

主决策 10 Hz。过滤预测时域按当前速度、最大加速度与移动威胁动态变化，约 0.9–1.8 秒；安全余量约 0.4–0.99 m。它会拒绝预测余量不足的请求，也可能拒绝前进分量过小或垂直速度过大的请求。相邻改写按连续段统计，不能把每个 100 ms 都解释成一次险些撞机。判碰用外接球半径 0.34 m，与树干和主要树枝胶囊、冠簇椭球、建筑盒/轮廓覆盖、车辆及行人外接盒计算净空。细叶、门牌、栏杆和装饰不是逐三角形的独立碰撞体。蛇山北 0.36 m 覆盖格最坏可外扩约 0.51 m。地图俯视投影与物理共用场景；架空门洞的底面高度另计。

## 复现环境

以下命令从仓库根执行，独立工作区的例子除外。本机使用 Node.js 24、Stable-Baselines3 2.7.1、PyTorch 2.9.1 CPU、Gymnasium 1.2.3、Edge 和 Windows。训练只用 CPU；视频和实时测试单独占用 GPU。Python 3.11–3.13 建议使用独立环境。PowerShell 无法直接运行 npm 时使用 `npm.cmd`。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch==2.9.1 --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\python.exe -m pip install -r requirements-risknav.txt
npm.cmd ci --prefix city --no-fund --no-audit
npm.cmd test --prefix city
npm.cmd run build --prefix city
npm.cmd run test:loading --prefix city
npm.cmd run test:browser --prefix city
npm.cmd run test:visitor --prefix city
npm.cmd run test:films --prefix city
.\.venv\Scripts\python.exe -X utf8 -m unittest discover -s tests -q
```

后文的 `python` 表示该虚拟环境的解释器。非 Windows 安装本地 Chromium 系浏览器后设置 `BROWSER_CHANNEL`，例如 `chrome`。浏览器脚本在 Windows 默认使用 msedge 与 Direct3D 11；其他硬件需调整相关启动选项。中文图表需安装可用的中文字体。

### 不改发布结果的快速检查

```bash
node city/live/recheck.mjs test han.41009.cross.5 shield 359
node --test city/live/survey.test.mjs city/live/courts.test.mjs
node city/live/publish-films.mjs --verify
```

第一条复算一条已知碰撞并保存 JSON 到 `runs/fpv/recheck`；最后一条需 FFmpeg，逐片检查网页视频字节、帧数、时长和索引。不要用视频中少量成功任务代替独立对照。

### 隔离重训与断点恢复

下列生产脚本会写入相对于其工作副本的 `models` 或 `reports`，**先建立隔离目录**。新目录不含原权重，按文件记录哈希，不复用旧训练输出。若只做评估，加 `--weights` 以复制已发布三维权重和必要索引。已有同名目录时拒绝覆盖。

```bash
node city/live/workspace.mjs reproduction1
cd runs/reproduction/reproduction1
npm ci --prefix city --no-fund --no-audit
python -X utf8 city/live/train.py --pilot --seed 557 --steps 8192
python -X utf8 city/live/train.py --pilot --seed 557 --steps 16384 --resume
```

试训使用 `runs/pilot`，仅用于核对反向传播、验证、导出和恢复。实际隔离检查运行到 16,384 步时验证到达 0/48，不能将流水线通畅视为有效模型。恢复时读入模型与优化器，根据已训练步数重新生成采样环境；不承诺逐位复现未中断训练的随机流。完整训练在同一隔离副本逐段执行：

```bash
python -X utf8 city/live/series.py
python -X utf8 city/live/series.py --encounter
node city/live/models.mjs
python -X utf8 city/live/parity.py
node city/live/evaluate.mjs
node city/live/evaluate.mjs --additional
python -X utf8 city/live/report.py
node city/live/endurance.mjs
```

[原始配置](live/config.json)：117、238、359 各跑完整与去历史，基础与交会两个阶段各 1,048,576 步。基础课程逐步提高密度、距离、速度与改点比例，交会课程加入近障碍终点和动态交会。原始 12 次训练总预算 12,582,912 步。选模按验证成绩而非最终步数。主试验和压力试验同编号、不同场景，不合并推断。

```bash
python -X utf8 city/live/transfer.py
node city/live/transfer.mjs
python -X utf8 city/live/transfer.py --subgoal
node city/live/transfer.mjs --subgoal
python -X utf8 city/live/transfer.py --local
node city/live/local-select.mjs
python -X utf8 city/live/parity.py --study local
node city/live/district-eval.mjs
node city/live/district-eval.mjs --local
node city/live/archive-audit.mjs
node city/live/filter-audit.mjs --diagnostic
node city/live/filter-audit.mjs
python -X utf8 city/live/followup.py dense subgoal filter district local
node city/live/tour-eval.mjs
node city/live/survey-eval.mjs
node city/live/survey-eval.mjs --rapid
```

补训按 [密林](live/transfer.json)、[混合子目标](live/subgoal.json)、[街区专项](live/local.json) 的验证规则选择，分别新增 3,145,728、4,718,592 和 6,291,456 步。后两条分支共同从密林选中模型独立开始，不是顺序叠加。至 4L 的总正式新增采样为 26,738,688 步，排除小预算开发试训。重复执行训练批处理会跳过已完成作业；若中断可从最近一次已完成的检查点继续。模型反序列化只用于可信权重。校验值说明文件一致性，不能证明来源可信。

| 证据 | 检查内容 |
|---|---|
| [主试验](../reports/fpv/test/README.md)、[额外场景](../reports/fpv/additional/README.md) | 4,800 和 7,200 回合，完整、无历史、几何、引导与过滤 |
| [密林](../reports/fpv/dense/README.md)、[混合子目标](../reports/fpv/subgoal/README.md)、[保护器](../reports/fpv/filter/README.md) | 另行设题的补充诊断，不能与主试验按分母相加 |
| [五区原策略](../reports/fpv/district/README.md)、[专项](../reports/fpv/local/README.md) | 9,600 与 4,200 条，扣除重复几何基线 600 条，合计 13,200 |
| [逆序重算](../reports/fpv/audit/repeat.json) | 13,800 条均无结局变化；一条重复几何记录有连续量差异，保留了两个版本 |
| [单张巷道](../reports/fpv/survey/README.md) | 公开轮廓，开发时已经查看。两轮各 960 条，固定目标重复，不合并计算 |
| [长测任务](live/missions.mjs)、[五区连续任务](live/tours.mjs)、[地图巷道](live/survey-tour.mjs) | 仅下达新目标，不覆盖状态；到时仍在执行的目标不计到达 |
| [训练日志与曲线](../reports/fpv/training.csv)、[专项曲线](../reports/fpv/local/training.png) | 验证分数、策略版本及模型对应关系 |

### 录制与性能

在具备完整 `docs` 资源的单独检出中进行。安装 FFmpeg 7（含 H.264 解码与 libx264）并将可执行文件加入 PATH，或设置 `FFMPEG` 为完整路径。导出需支持 WebCodecs 的 Chromium、WebGL 2 和本机 H.264 编码器。原片约 18 Mb/s，十分钟约 1.35 GB，封装期还需要临时空间。

```bash
node city/live/record.mjs --district survey
node city/live/record.mjs --district housing
node city/live/record.mjs --district all
node city/live/publish-films.mjs
node city/live/publish-films.mjs --verify
node city/live/benchmark.mjs
node city/live/benchmark.mjs --districts
node city/live/benchmark.mjs --studio
node city/live/benchmark.mjs --fullscreen
node city/live/benchmark.mjs --native
node city/live/realtime.mjs
node city/live/realtime.mjs --scene=lanes
```

`--district all` 含前列两个任务，相同构建的已存在视频会跳过。原片、观测与生成证明在 `runs/live-films/district`，公开保留 [全解码记录](../reports/fpv/films) 和 [逐决策数据](../reports/fpv/tours)。原片若存在且渲染版本不同，录制器会停止，避免静默覆盖；确需重录请先另存旧文件再用 `--replace`。网页重转码同样需要明确使用 `--replace`。渲染细节、字体与编码器版本可能不同；校验飞行一致性看观测、请求、执行和时序而不是跨机器比较 MP4 字节。全程未添加音轨。

定步长导出不是渲染帧率测试。`benchmark` 分别记录浏览器帧间隔、画布实际尺寸、物理与决策的墙钟速率，以及通过 nvidia-smi 采样的设备总显存；后者包含桌面及其他进程。实时耐久按真实时钟运行，另存时钟比、每 30 秒状态、完整日志和丢帧统计，发生失败也会保存记录。浏览器计时分辨率可能高于一次网络推理的时间，单次读数为零不表示零开销。
