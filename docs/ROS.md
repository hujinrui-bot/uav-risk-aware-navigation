# 从 ROS 里程计到轨迹核验

[打开回放](https://hujinrui-bot.github.io/uav-risk-aware-navigation/telemetry.html) · [原始采样统计](results/telemetry/summary.json) · [消息适配](../risknav/ros_bridge.py) · [计算方法](../risknav/telemetry.py) · [回环测试](../scripts/check_ros.py)

本模块检验一个具体假设：如果速度大小相同，沿传感器指向和沿最近一步位移预测短期位置，误差有多大？另用虚拟几何检验项目中的线段净空算法。

| 层次 | 输入 | 已检查 | 未检查 |
|---|---|---|---|
| 基线研究 | 40 张二维仿真地图 | 840 回合、轨迹和干预 | 真机闭环避障 |
| 真实数据复算 | ETH Zurich 的两条 EuRoC 参考轨迹 | 53,084 个带时间戳的位姿、方向差、短期预测和虚拟区净空 | 原始图像定位、真实障碍物距离、相机到机头的外参 |
| ROS 对接 | 上述记录生成的里程计 | ROS 1 Noetic 日志回读、ROS 1 和 ROS 2 Humble 的隔离回环 | 现场 VINS、MAVROS、飞控、机载算力和网络时延 |

**只读边界**：观察程序只订阅位姿，不向飞控发布命令。测试脚本只在本机的独立参考话题上发布位姿。公开记录是他人的飞行实验，不是本项目操控无人机的记录。原有模型权重、训练坐标和仿真成功率均未迁移到现场。

## 1. 复算公开数据

在仓库根目录运行。Windows 或 Linux 均可。数据分析用 Python、NumPy；不要求安装 ROS 或 PyTorch。两个 CSV 总计约 9 MB，下载到忽略提交的 `runs/`。使用独立环境时先安装 NumPy。

```bash
python -m pip install numpy
python scripts/build_telemetry.py --download
python -m risknav.ros_bridge csv runs/V1_02_medium.csv --disk 0 0 0.3 --out runs/reference.json
```

- 构建器使用固定的 [VINS-Mono 数据路径](https://github.com/HKUST-Aerial-Robotics/VINS-Mono/tree/90dabb5ec79946ae42fd2e1e91d4e69aabe1e25d/benchmark_publisher/config)，按 [SHA-256 白名单](../risknav/ros_bridge.py) 验证两份输入。离线时，先放入 `runs/V1_02_medium.csv` 和 `runs/MH_01_easy.csv`，再运行不带下载选项的构建命令。输入校验失败不会发布结果。
- `docs/telemetry.html` 可离线打开。“打开记录”读取本机分析 JSON，不向服务器发送。文件上限为 40 MB、15 万帧。下载按钮只导出统计，不附带逐帧位置。自行导入的数据默认来源待核对。
- `--disk X Y R` 在输入参考系的 XY 平面上定义一个半径为 R 米的**虚拟**圆。示例选原点、半径 0.3 米。省略它就不报告净空。负值表示线段进入虚拟区，并非真机碰撞。文件输出不会覆盖已有记录。

## 2. ROS 1 日志与现场接口

使用已经安装 ROS 的终端，先加载对应环境。这里使用 Noetic 的 Python 3 和系统 NumPy，避免把训练环境的二进制依赖混进 ROS。

```bash
source /opt/ros/noetic/setup.bash
python3 -m risknav.ros_bridge pack runs/V1_02_medium.csv --out runs/reference.bag
python3 -m risknav.ros_bridge bag runs/reference.bag --topic /risknav/reference/odom --disk 0 0 0.3 --out runs/from-bag.json
python3 scripts/check_ros.py runs/V1_02_medium.csv
```

`pack` 仅写磁盘，默认话题为 `/risknav/reference/odom`，只填时间戳、坐标系和位姿；不生成可信的速度或协方差。无需把日志播放到运行中的飞行系统。`bag` 只读指定话题，不重放其他消息。不要把生成的参考日志接入飞控。

| 适配对象 | 话题示例 | 消息 |
|---|---|---|
| 浙大 Fast-Drone-250 的 VINS 快速里程计 | `/vins_fusion/imu_propagate` | `nav_msgs/Odometry` |
| 同一工程的优化里程计 | `/vins_fusion/odometry` | `nav_msgs/Odometry` |
| MAVROS 的局部位姿（按实际命名空间调整） | `/mavros/local_position/pose` | `geometry_msgs/PoseStamped` |
| 其他发布标准里程计的系统 | 实际话题，例如 `/odom` | `nav_msgs/Odometry` |

来源：[Fast-Drone-250 的话题映射](https://github.com/ZJU-FAST-Lab/Fast-Drone-250/blob/8ff64274b161bb829653faf5946656658e7e2c9f/src/realflight_modules/px4ctrl/launch/run_ctrl.launch)、[里程计发布定义](https://github.com/ZJU-FAST-Lab/Fast-Drone-250/blob/8ff64274b161bb829653faf5946656658e7e2c9f/src/realflight_modules/VINS-Fusion/vins_estimator/src/utility/visualization.cpp)、[MAVROS](https://github.com/mavlink/mavros)。这里只依照公开消息接口独立实现，不分发上游工程、硬件图纸、模型或实验视频。

已有数据源正在运行、且已获得使用许可时，可选用以下命令之一。先确认发布者、单位、参考坐标系、传感器安装方向和时钟；应在静置、安全、不驱动电机的条件下检查。此项目不启动或配置飞控。

```bash
python3 -m risknav.ros_bridge listen --topic /vins_fusion/imu_propagate --seconds 30 --out runs/vins.json
python3 -m risknav.ros_bridge listen --type pose --topic /mavros/local_position/pose --seconds 30 --out runs/local-pose.json
```

## 3. ROS 2 接口与复现结果

```bash
source /opt/ros/humble/setup.bash
RMW_IMPLEMENTATION=rmw_cyclonedds_cpp python3 scripts/check_ros.py runs/V1_02_medium.csv
python3 -m risknav.ros_bridge listen --topic /odom --seconds 30 --out runs/odom2.json
```

ROS 2 在线订阅使用传感器 QoS。现场请与发布端的 ROS 域、网络和中间件配置匹配。上面的 Cyclone DDS 设置只用于本机测试进程，要求已安装该实现；本次环境的默认中间件在仅本机模式下节点发现超时。没有修改全局配置。当前离线 bag 读取仅支持 ROS 1。

- 全量回读：V1_02_medium 的 16,702 条位姿写入 ROS 1 bag 后读回，与直接读 CSV 对比，时间、位置、速度与净空逐帧一致，角度最大绝对差不超过 5×10⁻¹⁶ rad。两条路径调用同一个分析器，测的是序列化和适配的一致性，不是独立的定位精度验证。
- 在线回环：在两个 ROS 版本分别取同一序列中间的 601 个样本，发布和订阅分属不同进程。ROS 1 使用独立主节点，ROS 2 限定本机；话题为独立测试名称。两次均收到 601 条，并逐帧核对输出和 500 个配对窗口的统计，绝对容差 10⁻⁹。发送节奏不等于原飞控节奏，不能据此报告真机吞吐或延迟。
- 本地日志的坐标、话题和时间片可能披露敏感信息。请存入 `runs/`，不要把私人 JSON 或日志放到公开目录。

## 4. 指标、结果和局限

按消息头时间排序要求读取，乱序或重复、参考系变化、非有限值或明显偏离单位长度的四元数将报错。大于 0.25 秒的间隔视为断点，不计算跨断点的航程、速度、预测或扫掠。速度用投影位置的一阶后向差分，避免混用世界系和机体系的速度。低于 0.2 m/s 时不定义航迹角。传感器正 X 轴近似竖直时不计算其水平方向。仅适用于 XY 为水平面、坐标以米计的固定局部系；不会自动把原始飞控坐标转换为 ROS 坐标。

对每个有效起点，取约 0.5 秒后的首个观测，允许额外 25 ms。两个预测器共享同一个起点、水平速度大小、终点时刻；一个沿传感器 +X 投影外推，另一个沿最近位移方向外推。用预测与参考 XY 坐标之间的欧氏距离评估。没有把未来速度或障碍信息交给预测器。

| 序列 | 时长 | 水平航程 | 配对窗口 | 沿 +X 的中位数 / P95 | 沿位移的中位数 / P95 |
|---|---:|---:|---:|---:|---:|
| V1_02_medium | 83.505 s | 72.82 m | 15,127 | 0.385 / 1.158 m | 0.115 / 0.299 m |
| MH_01_easy | 181.905 s | 71.51 m | 25,095 | 0.274 / 0.665 m | 0.037 / 0.167 m |

两条记录都未出现超过阈值的断点。窗口高度重叠，不是独立飞行实验。数据集的传感器轴并非已标定的机头轴；两种预测误差的差距可能包含外参、侧移、姿态变化和数据平滑的影响。这里没有拟合动力学参数，也不能据此推断某个控制器更安全。

公开页面按 0.2 秒分窗，显示平均位置、平均速度、方向的圆均值和窗内最小虚拟净空，时间取窗内末帧。全程指标在聚合前计算。最小净空使用 [RiskNav 的相对线段算法](../risknav/safety.py)；图中平均位置可能不等于最接近测试圆的瞬时位置。

**数据引用**：M. Burri 等，[The EuRoC micro aerial vehicle datasets](https://doi.org/10.1177/0278364915620033)，2016，[ETH Zurich 数据说明](https://ethz-asl.github.io/datasets/euroc-mav/)。输入为港科大 [VINS-Mono](https://github.com/HKUST-Aerial-Robotics/VINS-Mono) 镜像中的参考状态 CSV，不是本项目从相机重建的位姿。仓库仅提供复算程序和统计派生结果，不附原始数据。图标来自 [Lucide](icons/LICENSE)。
