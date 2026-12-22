"""Import ROS poses without publishing, replaying commands, or connecting to a flight controller."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import time

from .telemetry import analyze, from_ros, load_euroc


TOPIC = "/vins_fusion/imu_propagate"
PUBLIC = {
    "fed415eee44313584b9c4f61010dac146d5e4a4a35301db25b1ecd7d4d91b5f0": "V1_02_medium",
    "aae2d7c5684724c8afe364d2fd8499a6ed77a9169adf03736531f67d8e7b2117": "MH_01_easy",
}


def digest(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as raw:
        for block in iter(lambda: raw.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def read_bag(path, topic):
    """Read only an allowlisted pose type, never invoke 'rosbag play'."""
    import rosbag
    with rosbag.Bag(str(path), "r") as bag:
        info = bag.get_type_and_topic_info().topics.get(topic)
        if info is None or info.msg_type not in ("nav_msgs/Odometry", "geometry_msgs/PoseStamped"):
            raise ValueError("expected Odometry or PoseStamped on %s" % topic)
        for _, msg, _ in bag.read_messages(topics=[topic]):
            yield from_ros(msg)


def make_bag(path, out, topic):
    """Create an offline reference file, without sending any messages."""
    import rosbag
    import rospy
    from nav_msgs.msg import Odometry
    if out.exists():
        raise FileExistsError(out)
    samples = list(load_euroc(path))
    analyze(samples)
    out.parent.mkdir(parents=True, exist_ok=True)
    with rosbag.Bag(str(out), "w") as bag:
        for i, sample in enumerate(samples):
            msg = Odometry()
            msg.header.frame_id = sample.frame
            msg.header.seq = i
            msg.header.stamp = rospy.Time(*divmod(sample.ns, 1_000_000_000))
            msg.child_frame_id = "euroc_sensor"
            p, q = msg.pose.pose.position, msg.pose.pose.orientation
            p.x, p.y, p.z = sample.xyz
            q.w, q.x, q.y, q.z = sample.wxyz
            bag.write(topic, msg, msg.header.stamp)
    print(json.dumps({"reference_messages": len(samples), "topic": topic}))


def collect(topic, msg_type, seconds, limit):
    from geometry_msgs.msg import PoseStamped
    from nav_msgs.msg import Odometry

    cls = Odometry if msg_type == "odom" else PoseStamped
    data = []
    if not 0 < seconds <= 3600 or not 2 <= limit <= 1_000_000:
        raise ValueError("seconds must be in (0, 3600], samples in [2, 1000000]")
    deadline = time.monotonic() + seconds

    def receive(msg):
        if len(data) < limit:
            data.append(from_ros(msg))

    def waiting():
        return len(data) < limit and time.monotonic() < deadline

    version = os.environ.get("ROS_VERSION")
    if version == "1":
        import rospy
        rospy.init_node("risknav_observer", anonymous=True, disable_rosout=True)
        sub = rospy.Subscriber(topic, cls, receive, queue_size=4096)
        try:
            while not rospy.is_shutdown() and waiting():
                time.sleep(.01)  # wall clock also advances with a paused /clock
        finally:
            sub.unregister()
    elif version == "2":
        import rclpy
        from rclpy.qos import qos_profile_sensor_data
        rclpy.init(args=[])
        node = rclpy.create_node("risknav_observer", enable_rosout=False)
        try:
            node.create_subscription(cls, topic, receive, qos_profile_sensor_data)
            while rclpy.ok() and waiting():
                rclpy.spin_once(node, timeout_sec=.05)
        finally:
            node.destroy_node()
            if rclpy.ok():
                rclpy.shutdown()
    else:
        raise ValueError("source a ROS 1 or ROS 2 setup.bash before recording")
    return data


def main():
    p = argparse.ArgumentParser(description=__doc__)
    modes = p.add_subparsers(dest="mode", required=True)
    for name in ("csv", "pack", "bag", "listen"):
        sub = modes.add_parser(name)
        if name != "listen":
            sub.add_argument("input", type=Path)
        if name != "csv":
            sub.add_argument("--topic", default="/risknav/reference/odom" if name == "pack" else TOPIC)
        if name == "listen":
            sub.add_argument("--seconds", type=float, default=30.)
            sub.add_argument("--limit", type=int, default=100000)
            sub.add_argument("--type", choices=("odom", "pose"), default="odom")
        if name != "pack":
            sub.add_argument("--disk", type=float, nargs=3, metavar=("X", "Y", "RADIUS"))
            sub.add_argument("--max-gap", type=float, default=.25)
            sub.add_argument("--min-speed", type=float, default=.2)
        sub.add_argument("--out", type=Path, required=True)
    args = p.parse_args()
    if args.out.exists():
        p.error("output already exists; choose a new path")
    source = {"kind": args.mode, "origin": "unverified"}
    if args.mode != "csv":
        if not args.topic.startswith("/") or not args.topic.strip("/"):
            p.error("use an absolute ROS topic name")
        source["topic"] = args.topic
    try:
        if args.mode == "pack":
            make_bag(args.input, args.out, args.topic)
            return
        if args.mode == "listen":
            source.update(ros_version=os.environ.get("ROS_VERSION"), message=args.type)
            rows = collect(args.topic, args.type, args.seconds, args.limit)
        else:
            source["sha256"] = digest(args.input)
            if args.mode == "csv":
                rows = load_euroc(args.input)
                if source["sha256"] in PUBLIC:
                    source.update(origin="EuRoC", sequence=PUBLIC[source["sha256"]])
            else:
                rows = read_bag(args.input, args.topic)
        result = analyze(rows, args.disk, args.max_gap, args.min_speed)
        result["source"] = source
        args.out.parent.mkdir(parents=True, exist_ok=True)
        with args.out.open("x", encoding="utf-8") as f:
            json.dump(result, f, allow_nan=False, separators=(",", ":"))
        print(json.dumps({"source": source, "metrics": result["metrics"]}, allow_nan=False))
    except ImportError as exc:
        p.error("ROS environment not available (%s); source setup.bash, or use csv" % exc)
    except (ValueError, OSError, OverflowError) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
