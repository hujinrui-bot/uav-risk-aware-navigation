# 资料、选型与授权

检索与核对：2026-12-24。论文列首次公开年份或正式发表日；代码日期为此次 GitHub API 读取的最后推送日（UTC），不是持续维护或当前可复现的保证。文档没有单一稳定版日期的列明查阅版。仓库可读不意味着其所有代码与素材都能重新发布。这里的外部飞行实验未在本机复现，不能直接比较论文飞行速度、成功率或机载算力。

## 避障研究的依据

| 资料与来源 | 要解决的问题 | 值得采用 | 限制、可用性 | 本项目实际使用 |
|---|---|---|---|---|
| 浙大 FAST，[实验室](https://zju-fast-lab.github.io/)；Zhou 等，[EGO-Planner 论文](https://arxiv.org/abs/2008.08835)，2020；[代码](https://github.com/ZJU-FAST-Lab/ego-planner)，[重规划状态机](https://github.com/ZJU-FAST-Lab/ego-planner/blob/master/src/planner/plan_manage/src/ego_replan_fsm.cpp) | 有限机载计算条件下在障碍附近优化轨迹 | 检查目标替换、轨迹执行、碰撞检查与应急分支的边界；代码中执行回调与安全检查有不同周期 | GPL-3.0，2025-03-08；ROS/C++，有自己的地图、样条和状态估计前提 | 只借鉴职责划分。这里是局部速度控制和有界跟踪，不使用其优化器，不是其代码的浏览器移植 |
| Zhou 等，[Swarm of micro flying robots in the wild](https://doi.org/10.1126/scirobotics.abm5954)，2022-05-25；[EGO-Planner-v2 项目资料](https://github.com/ZJU-FAST-Lab/EGO-Planner-v2) | 密集非结构化环境中的群体自主飞行 | 连续穿越、感知与规划受计算限制、多个移动对象 | 核对发表元数据、摘要和作者仓库；GPL-3.0，2023-10-16。未将该论文全文或完整机载系统当作已复现材料 | 密林和运动交会设为测试；本项目是单机、已知静态地图、模拟感知，无群体协同或实飞结论 |
| Han 等，[Fast-Tracker 原文](https://arxiv.org/pdf/2011.03968)，2020-11-08；[实现](https://github.com/ZJU-FAST-Lab/Fast-Tracker)；He 等，[FAST-Dynamic-Vision](https://arxiv.org/abs/2103.05903)，2021，[项目](https://github.com/ZJU-FAST-Lab/FAST-Dynamic-Vision) | 有遮挡时跟踪移动目标及估计运动 | 前者的短时预测和可见性权衡；后者把动态检测与轨迹估计分开 | 两仓库 GPL-3.0，分别 2021-06-21、2021-11-13。事件相机、深度、标定和跟踪与仿真目标 ID 不是一回事 | 只在感知半径内保存历史位置差，过滤器用短时恒速近似。没有实现事件视觉、深度网络或其多项式预测 |
| Wang 等，[GCOPTER](https://github.com/ZJU-FAST-Lab/GCOPTER)，[论文](https://doi.org/10.1109/TRO.2022.3160022)，2022；Hou 等，[Primitive-Swarm 及代码](https://github.com/ZJU-FAST-Lab/Primitive-Planner)，2025 | 轨迹的时间分配、动力学可行性、快速搜索候选 | 转弯不等于瞬间改变速度；可先从有限候选检查在线成本 | 前者 MIT，2023-10-15；后者 GPL-3.0，2026-08-26。不是 PPO 方案 | 不复用源码；底层有惯性和制动包络，过滤器评价有限速度候选，没有实现 MINCO、全刚体或群体控制 |
| 苏黎世大学 RPG 实验室 Loquercio 等，[Learning high-speed flight in the wild](https://doi.org/10.1126/scirobotics.abg5810)，2021；[仓库](https://github.com/uzh-rpg/agile_autonomy)，[部署管线](https://github.com/uzh-rpg/agile_autonomy/blob/main/planner_learning/src/PlannerLearning/PlannerBase.py) | 从训练场景迁移到快速自主飞行 | 区分策略、状态、参考轨迹与执行时刻，检查推理所需输入 | **非浙大**。GPL-3.0，2023-01-23；涉及深度感知、专家示范、Flightmare 和 ROS | 分离状态采样、可视化和控制日志；没有从图像学习，不宣称复现其视觉泛化能力 |

## 学习与实验设计

| 资料与来源 | 要解决的问题 | 值得采用 | 适用限制 | 本项目实际使用 |
|---|---|---|---|---|
| Schulman 等，[PPO 原文](https://arxiv.org/pdf/1707.06347)，2017；[SB3 文档](https://stable-baselines3.readthedocs.io/en/master/modules/ppo.html)、[PPO 源码](https://github.com/DLR-RM/stable-baselines3/blob/v2.7.1/stable_baselines3/ppo/ppo.py) | 在新采样上重复更新策略 | 裁剪比率目标、优势估计、多个 epoch、小批量和 KL 诊断 | SB3 MIT，2026-12-11；版本固定 2.7.1，MLP 可用 CPU。裁剪不能保证碰撞安全 | 实际运行 SB3 PPO，64 个并行环境、连续三轴动作；导出确定性均值并裁剪，逐观测与原权重比对 |
| Tai 等，[Virtual-to-real deep reinforcement learning: Continuous control of mobile robots for mapless navigation](https://arxiv.org/pdf/1703.00420)，2017；Long 等，[Towards optimally decentralized multi-robot collision avoidance](https://arxiv.org/pdf/1709.10082)，2017 | 目标条件与移动对象避让 | 相对目标、稀疏局部测距、自身速度、历史与多阶段场景 | 论文方法参考，未导入第三方策略；轮式机器人运动学不适用于多旋翼 | 使用目标对齐的 3×16 扇区代理观测和三轴速度；动态历史用独立重训消融，非实测激光 |
| Florensa 等，[Reverse curriculum generation](https://arxiv.org/pdf/1707.05300)，2017；Peng 等，[Dynamics randomization](https://arxiv.org/pdf/1710.06537)，2017 | 难任务初始奖励稀疏、对固定动力学过拟合 | 从近目标开始；跨回合变化响应、传感和扰动 | 未实现反向起点生成，用户设备也没有提供真机噪声标定 | 人工分阶段增加密度、限速、换点与动态交会；时延、加速度、响应参数和测距误差为仿真假设 |
| Wabersich 与 Zeilinger，[A predictive safety filter](https://arxiv.org/pdf/1812.05506)，2018，v4 2021 | 如何避免不合约束的学习指令 | 先测试请求，必要时再替换，区分原始与执行动作 | 原文的可行性、安全终端集与不确定性前提在这里没有满足 | 用有限时域候选过滤而非认证控制屏障。公开干预率、失败和预估净空；不声称安全证明 |
| 清华等，[FlightBench 论文](https://arxiv.org/abs/2406.05687)、[仓库](https://github.com/thu-uav/FlightBench)，2024 | 如何在多种任务难度下公平检验飞行规划 | 同一批地图上同时统计安全、速度、成功和失败 | GPL-3.0，2025-04-08；基于 Flightmare、视觉输入等，不直接兼容 | 自建匹配的 5 类任务 × 3 档速度和额外密林压力集，未使用其排行榜或数据 |

## 平台、交互和画质

| 资料与来源 | 问题 | 值得采用 | 限制 | 实际取舍 |
|---|---|---|---|---|
| [Flightmare](https://github.com/uzh-rpg/flightmare)，2020；[gym-pybullet-drones](https://github.com/learnsyslab/gym-pybullet-drones)，2020 | 如何兼顾高吞吐训练与展示 | 物理与图形解耦；独立物理步和控制步 | Flightmare 最近推送 2024-06-14，GitHub 对许可证返回 NOASSERTION，应按各组件复核；Unity 与原生环境有安装成本。后者 MIT，2026-12-23，可做刚体对照 | 只参考体系；训练和浏览器共用同一份动力学、碰撞、观测实现，避免跨引擎复制误差。简化模型不替代刚体引擎 |
| [Isaac Sim 当前系统要求](https://docs.isaacsim.omniverse.nvidia.com/latest/installation/requirements.html)、[Gazebo GUI](https://gazebosim.org/docs/latest/gui/) | RTX 渲染、传感器及实际机器人仿真 | 实时与批量分离，控制时间、暂停和场景状态 | 查阅版 Isaac Sim 最低规格表列 32 GB RAM、16 GB VRAM、RTX 4080；本机 16 GB + RTX 3060 Laptop 6 GB 未达该表。Gazebo 需额外桌面环境和桥接 | 本项目未安装或运行二者；用 Node 做无画面采样，浏览器展示，离线逐帧编码 |
| [QGroundControl 飞行界面](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/fly_view/fly_view.html)、[计划视图](https://docs.qgroundcontrol.com/master/en/qgc-user-guide/plan_view/plan_view.html)、[PX4 多旋翼位置模式](https://docs.px4.io/main/en/flight_modes_mc/position.html) | 飞行观察、地图下点、运行控制及刹停 | 视图互补、地图缩放定位、状态反馈，速度与加速度分离 | 参考在线手册，不复用界面资源和飞控实现。真机的解锁、失联、返航和急停另有要求 | 大画面并排地图、目标拒绝、暂停和导出；没有飞控写接口，也不使用真机地图作为本地避障事实 |
| [Three.js 材质](https://threejs.org/docs/pages/MeshStandardMaterial.html)、[渲染器](https://threejs.org/docs/pages/WebGLRenderer.html)、[渲染目标](https://threejs.org/docs/pages/WebGLRenderTarget.html)、[Unity 植被说明](https://docs.unity3d.com/Manual/terrain-Trees.html) | 能量、粗糙度、阴影与模型切换的成本 | 色彩空间、法线、实例化、抗锯齿、防远处突然切换 | Three.js r180 MIT、WebGL 2；Unity 手册只读。屏幕空间方法看不到屏外物体 | PBR 地面、树干、车辆与非 PBR 的叶片、门窗近似混用；太阳阴影、局部接触、天空贴图、湿地反射；不以运动模糊盖住细节 |
| [Poly Haven 授权](https://polyhaven.com/license)、[EZ Tree](https://github.com/dgreenheck/ez-tree) | 无付费许可的纹理及林下几何 | 地表照片、叶片透明度、树皮、不同草丛与蕨类 | Poly Haven 资产 CC0，不等同于其网站/API 代码；EZ Tree MIT，2026-07-16。大型单树完整资产不适合大量网页实例 | 采用下述清单的贴图和压缩植物几何；树木结构使用场景生成器的主干、分枝和树冠簇，非激光扫描 |

## 地理与素材边界

- [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright) © OpenStreetMap contributors，开放数据库许可 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。经 [OpenFreeMap](https://openfreemap.org/quick_start/) / [OpenMapTiles](https://openmaptiles.org/) 取得。派生地图数据 [wuhan.json](../docs/city/wuhan.json) 的 OSM 部分沿用 ODbL；[瓦片版本和校验值](../docs/city/sources.json)、[转换程序](map.mjs)。版本 20261220_080001_pt，四个地标附近各约 1.52 km 见方，共 1,772 个建筑轮廓；页面只选场外且距中心约 510 m 内的建筑。发布的代码和模型不因此被宣称使用同一许可。
- 采样的高程层来自 [AWS Terrarium / Mapzen](https://registry.opendata.aws/terrain-tiles/)，[归属清单](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)。Global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey; Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration. 该层保留供复核，**当前飞行场地不以其为地面真值**。局部地面高度由同一解析函数驱动物理和网格。
- [主要贴图和原作者](textures/credits.json)、[地面法线、草、蕨类及来源文件](textures/ground-credits.json)。天空是经色调映射的全景 JPG，不是武汉天空测光或原始高动态范围图。店名和装饰为人工合成，未采用地图街景截图、无权分发的三维瓦片或付费模型。
- EZ Tree 中的橡树树皮底色、法线与粗糙度来自 [Poly Haven / Bark Brown 02](https://polyhaven.com/a/bark_brown_02)，CC0。相机弱振动是跟随加速度的假设性支架响应，未标定为真实机型；没有添加生成式画面、随机抖动、光流插帧或遮挡性的运动模糊。
- 新街区使用 EZ Tree 随附的 [Bark Willow 02](https://polyhaven.com/a/bark_willow_02) 树皮与四种叶片；[道具清单](textures/props-credits.json)列出苔岩、树桩、枯木、长椅、花箱与混凝土隔离墩的作者、CC0 链接及原文件校验值。使用 [meshoptimizer](https://github.com/zeux/meshoptimizer) 1.3.0（MIT）在[资源准备](props.mjs)时减面。外观网格不是逐三角形碰撞体；测距与判碰共同使用简化包围体。
- [武昌街坊尺度样本](../docs/city/lanes.json)是从上述 OSM 数据中[提取](blocks.mjs)的 95 个建筑样本，作为派生地图数据同样按 ODbL 1.0 发布。它们用于估计尺寸与局部方向，**楼栋的分布、层高、门洞、店招、河岸、车流和行人位置均为模拟**。没有取得这五处地标可再发布的近景实景扫描数据。未把武汉的公开轮廓或手机照片当作实时激光地图。
- “蛇山北 · 地图巷道”是近景数据使用的例外：[survey.mjs](live/survey.mjs) 从 [wuhan.json](../docs/city/wuhan.json) 的 tower 区旋转裁剪 104 个建筑轮廓及 8 条道路片段。房屋平面沿用 OSM 映射，部分高度是估计，门牌、墙面、树木、巷宽、路灯及交通均为模拟。0.36 m 覆盖方格只用于保守碰撞和测距，未把轮廓的精度等同于测绘精度。网站脚本包中的上述数据同样适用 ODbL。其他场景仍仅以场外地图和样本尺度为参考；[错落里弄](live/courts.mjs)使用程序化的错位楼行和庭院。
- 软件与图标再分发声明见 [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES.md)。本文献表不授予任何第三方飞行代码的复制权限。
