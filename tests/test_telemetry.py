"""Read-only pose inputs and planar trace diagnostics. No ROS installation required."""
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace as Obj
import unittest

from risknav.ros_bridge import PUBLIC
from risknav.telemetry import Sample, analyze, from_ros, load_euroc


def pose(ns, x, y=0., z=1., angle=0., frame="world"):
    return Sample(ns, frame, (x, y, z), (math.cos(angle / 2), 0., 0., math.sin(angle / 2)))


class TelemetryTests(unittest.TestCase):
    def test_published_records_and_windows_match(self):
        folder = Path(__file__).resolve().parents[1] / "docs" / "results" / "telemetry"
        summaries = json.loads((folder / "summary.json").read_text(encoding="utf-8"))
        bundle = (folder / "windows.js").read_text(encoding="utf-8").strip()
        prefix = "window.trajectoryWindows = "
        self.assertTrue(bundle.startswith(prefix) and bundle.endswith(";"))
        replays = json.loads(bundle[len(prefix):-1])
        self.assertEqual(len(replays), len(summaries))
        self.assertEqual({s["source"]["sha256"] for s in summaries}, set(PUBLIC))
        for summary, replay in zip(summaries, replays):
            source = summary["source"]
            self.assertEqual(PUBLIC[source["sha256"]], source["sequence"])
            self.assertEqual(source["origin"], "EuRoC")
            frames = replay.pop("frames")
            self.assertEqual(replay.pop("window_s"), .2)
            self.assertEqual(summary, replay)
            m = summary["metrics"]
            self.assertLess(len(frames), m["poses"])
            self.assertTrue(all(a["t"] < b["t"] for a, b in zip(frames, frames[1:])))
            self.assertAlmostEqual(m["duration_s"], frames[-1]["t"], places=4)
            self.assertAlmostEqual(m["min_clearance_m"], min(f["clearance"] for f in frames),
                                   delta=5.1e-6)
            self.assertLessEqual(m["projection"]["pairs"], m["moving_pairs"])

    def test_common_forecast_windows_and_no_crossing_a_gap(self):
        # Eastbound at 1 m/s, while the sensor's x-axis points north.
        rows = [pose(i*100000000, i*.1, angle=math.pi/2) for i in range(9)]
        rows += [pose(3000000000+i*100000000, 10.+i*.1, angle=math.pi/2) for i in range(9)]
        stats = analyze(rows)["metrics"]["projection"]
        self.assertEqual(stats["pairs"], 6)
        self.assertAlmostEqual(stats["axis_median_error_m"], math.sqrt(.5))
        self.assertAlmostEqual(stats["course_median_error_m"], 0.)

    def test_axis_nearly_vertical_not_a_heading(self):
        vertical = math.sqrt(.5)
        sample = Sample(50000000, "world", (1., 0., 1.), (vertical, 0., vertical, 0.))
        r = analyze([pose(0, 0.), sample])
        self.assertIsNone(r["frames"][1]["axis"])
        self.assertEqual(r["metrics"]["moving_pairs"], 0)

    def test_nonpositive_thresholds_and_invalid_time_fields(self):
        for kw in (dict(min_speed=0), dict(max_gap=float("nan"))):
            with self.assertRaises(ValueError):
                analyze([pose(0, 0.), pose(50000000, 1.)], **kw)
        with self.assertRaises(ValueError):
            from_ros(Obj(header=Obj(stamp=Obj(sec=1, nanosec=1_000_000_000))))

    def test_ros1_odom_ros2_pose(self):
        p = Obj(position=Obj(x=1., y=2., z=3.), orientation=Obj(x=0., y=0., z=0., w=1.))
        ros1 = Obj(header=Obj(frame_id="world", stamp=Obj(secs=123, nsecs=56)),
                   pose=Obj(pose=p), child_frame_id="")
        ros2 = Obj(header=Obj(frame_id="world", stamp=Obj(sec=123, nanosec=56)), pose=p)
        self.assertEqual(from_ros(ros1), from_ros(ros2))
        self.assertEqual(from_ros(ros2).ns, 123000000056)
        self.assertEqual(from_ros(ros1).xyz, (1., 2., 3.))

    def test_sweep_and_direction_are_independent(self):
        trace = [pose(0, -1., angle=math.pi/2), pose(200_000_000, 1., angle=math.pi/2)]
        result = analyze(trace, disk=(0., 0., .25))
        self.assertAlmostEqual(result["metrics"]["min_clearance_m"], -.25)
        self.assertEqual(result["metrics"]["path_xy_m"], 2.)
        self.assertAlmostEqual(result["metrics"]["median_axis_course_deg"], 90.)
        self.assertEqual(result["frames"][1]["speed"], 10.)
        self.assertTrue(result["read_only"])

    def test_gap_not_counted_as_motion_or_clearance(self):
        r = analyze([pose(0, -2.), pose(100000000, -1.), pose(2000000000, 1.),
                     pose(2100000000, 2.)], disk=(0., 0., .25))
        self.assertTrue(r["frames"][2]["gap"])
        self.assertIsNone(r["frames"][2]["speed"])
        self.assertEqual(r["metrics"]["gap_count"], 1)
        self.assertAlmostEqual(r["metrics"]["min_clearance_m"], .75)
        self.assertAlmostEqual(r["metrics"]["path_xy_m"], 2.)

    def test_hover_has_no_course_and_no_obstacles_by_default(self):
        result = analyze([pose(0, 1.), pose(50000000, 1., z=2.)])
        self.assertIsNone(result["metrics"]["min_clearance_m"])
        self.assertIsNone(result["metrics"]["median_axis_course_deg"])
        self.assertIsNone(result["frames"][1]["course"])
        self.assertEqual(result["metrics"]["path_xy_m"], 0.)

    def test_wrapped_angle(self):
        r = analyze([pose(0, 0.), pose(50000000, -1., -.001, angle=math.pi-.001)])
        self.assertLess(r["metrics"]["median_axis_course_deg"], .12)

    def test_reject_inconsistent_data(self):
        for second in (pose(1, 1.), pose(0, 1.), pose(2, math.nan),
                       pose(2, 1., frame="map"), pose(2, 1., frame=""),
                       Sample(2, "world", (0., 1., 2.), (0., 0., 0., 0.))):
            with self.subTest(second=second), self.assertRaises(ValueError):
                analyze([pose(1, 0.), second])
        for d in ((1., 2., 0.), (1., math.inf, 1.)):
            with self.assertRaises(ValueError):
                analyze([pose(0, 1.), pose(1000, 1.)], disk=d)
        with self.assertRaises(ValueError):
            analyze([pose(0, 0.)])

    def test_ground_truth_csv_preserves_nanoseconds(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp) / "test.csv"
            p.write_text("#timestamp, p_RS_R_x [m], p_RS_R_y [m], p_RS_R_z [m], q_RS_w [], q_RS_x [], q_RS_y [], q_RS_z []\n"
                         "1403715524907143168,0,1,2,1,0,0,0\n1403715524912143168,0,1,2,1,0,0,0\n",
                         encoding="utf-8")
            first, last = load_euroc(p)
            self.assertEqual(last.ns-first.ns, 5000000)
            self.assertEqual(first.ns, 1403715524907143168)
            p.write_text("foo,bar\n1,2\n", encoding="utf-8")
            with self.assertRaises(ValueError):
                list(load_euroc(p))
