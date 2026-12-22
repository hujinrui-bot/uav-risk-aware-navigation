"""Isolated, local Odometry loopback. Never publish reference data on a flight topic."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import xmlrpc.client

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import numpy as np
from risknav.ros_bridge import PUBLIC, TOPIC as VINS_TOPIC, digest, make_bag, read_bag
from risknav.telemetry import analyze, load_euroc

TOPIC = "/risknav/reference_%d/odom" % os.getpid()


def wait_until(predicate, seconds=15):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if predicate():
            return
        time.sleep(.04)
    raise TimeoutError("loopback discovery timed out")


@contextmanager
def running(args):
    child = subprocess.Popen(args, cwd=ROOT)
    try:
        yield child
    finally:
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=8)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


@contextmanager
def publisher(version):
    if version == "1":
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = str(sock.getsockname()[1])
        uri = "http://127.0.0.1:" + port
        os.environ.update(ROS_MASTER_URI=uri, ROS_IP="127.0.0.1", ROS_HOSTNAME="127.0.0.1")
        with running(["rosmaster", "--core", "-p", port]) as master:
            def ready():
                try:
                    return xmlrpc.client.ServerProxy(uri).getPid("/risknav_check")[2] == master.pid
                except OSError:
                    return False
            wait_until(ready)
            import rospy
            from nav_msgs.msg import Odometry
            rospy.init_node("risknav_fixture", anonymous=True, disable_rosout=True)
            pub = rospy.Publisher(TOPIC, Odometry, queue_size=100)
            try:
                yield pub.publish, pub.get_num_connections, Odometry
            finally:
                pub.unregister()
                rospy.signal_shutdown("finished loopback")
    else:
        os.environ.update(ROS_LOCALHOST_ONLY="1", ROS_DOMAIN_ID=str(30 + os.getpid() % 60))
        import rclpy
        from nav_msgs.msg import Odometry
        rclpy.init(args=[])
        node = rclpy.create_node("risknav_fixture", enable_rosout=False)
        pub = node.create_publisher(Odometry, TOPIC, 100)
        try:
            yield pub.publish, pub.get_subscription_count, Odometry
        finally:
            node.destroy_node()
            rclpy.shutdown()


def check(expected, actual):
    if isinstance(expected, dict):
        if not isinstance(actual, dict) or expected.keys() != actual.keys():
            raise AssertionError("different keys")
        for key in expected:
            check(expected[key], actual[key])
    elif isinstance(expected, list) and expected and isinstance(expected[0], dict):
        if len(actual) != len(expected):
            raise AssertionError("lost or additional messages")
        for a, b in zip(expected, actual):
            check(a, b)
    elif isinstance(expected, (list, float)):
        np.testing.assert_allclose(expected, actual, rtol=0, atol=1e-9)
    elif expected != actual:
        raise AssertionError((expected, actual))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("csv", type=Path)
    args = p.parse_args()
    version = os.environ.get("ROS_VERSION")
    if version not in ("1", "2"):
        p.error("source ROS first")
    seq = PUBLIC.get(digest(args.csv))
    if seq is None:
        p.error("expected an unmodified reference CSV")
    rows = list(load_euroc(args.csv))
    with tempfile.TemporaryDirectory() as tmp:
        if version == "1":
            # Test both the default Fast-Drone topic and the offline report math.
            bag = Path(tmp) / "reference.bag"
            make_bag(args.csv, bag, VINS_TOPIC)
            direct = analyze(rows, disk=(0., 0., .3))
            from_log = analyze(read_bag(bag, VINS_TOPIC), disk=(0., 0., .3))
            check(direct["metrics"], from_log["metrics"])
            # Avoid running thousands of independent array assertions for a whole log.
            for key in direct["frames"][0]:
                expected, actual = (np.asarray([f[key] for f in r["frames"]], dtype=float)
                                    for r in (direct, from_log))
                np.testing.assert_allclose(expected, actual, rtol=0, atol=1e-9)
            print("PASS: ROS 1 bag / %s / %s reference poses" % (seq, len(rows)))
        rows = rows[len(rows)//2:len(rows)//2+601]
        path = Path(tmp) / "stream.json"
        with publisher(version) as (publish, connected, message):
            cmd = [sys.executable, "-m", "risknav.ros_bridge", "listen", "--topic", TOPIC,
                   "--seconds", "25", "--limit", str(len(rows)), "--out", str(path)]
            with running(cmd) as child:
                wait_until(connected)
                time.sleep(.35)
                for sample in rows:
                    msg = message()
                    msg.header.frame_id = sample.frame
                    msg.child_frame_id = "euroc_sensor"
                    sec, ns = divmod(sample.ns, 1_000_000_000)
                    if version == "1":
                        msg.header.stamp.secs, msg.header.stamp.nsecs = sec, ns
                    else:
                        msg.header.stamp.sec, msg.header.stamp.nanosec = sec, ns
                    xyz, q = msg.pose.pose.position, msg.pose.pose.orientation
                    xyz.x, xyz.y, xyz.z = sample.xyz
                    q.w, q.x, q.y, q.z = sample.wxyz
                    publish(msg)
                    time.sleep(.01)
                if child.wait(timeout=30):
                    raise RuntimeError("observer exited with an error")
        report = json.loads(path.read_text(encoding="utf-8"))
        source = report.pop("source")
        if source != {"kind": "listen", "origin": "unverified", "topic": TOPIC,
                      "ros_version": version, "message": "odom"}:
            raise AssertionError("unexpected provenance")
        check(analyze(rows), report)
        print("PASS: ROS %s / %s / %s reference poses / atol=1e-9" % (version, seq, len(rows)))


if __name__ == "__main__":
    main()
