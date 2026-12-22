"""Read-only trajectory analysis in metres. Does not require a ROS installation."""
import csv
from dataclasses import dataclass
from pathlib import Path
from typing import Tuple

import numpy as np

from .safety import segment_clearance


@dataclass(frozen=True)
class Sample:
    ns: int
    frame: str
    xyz: Tuple[float, float, float]
    wxyz: Tuple[float, float, float, float]


def from_ros(msg):
    """ROS 1/2 Odometry and PoseStamped; never assume twist is in the world frame."""
    stamp = msg.header.stamp
    s, ns = ((stamp.secs, stamp.nsecs) if hasattr(stamp, "secs") else
             (stamp.sec, stamp.nanosec))
    if s < 0 or not 0 <= ns < 1_000_000_000:
        raise ValueError("invalid ROS time")
    pose = getattr(msg.pose, "pose", msg.pose)
    p, q = pose.position, pose.orientation
    return Sample(s * 1_000_000_000 + ns, msg.header.frame_id, (p.x, p.y, p.z),
                  (q.w, q.x, q.y, q.z))


def load_euroc(path):
    """Reference body poses, not raw camera measurements or controller outputs."""
    fields = ["#timestamp", "p_RS_R_x", "p_RS_R_y", "p_RS_R_z",
              "q_RS_w", "q_RS_x", "q_RS_y", "q_RS_z"]
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.reader(stream, skipinitialspace=True)
        header = next(rows, [])
        if [col.split(" [")[0].strip() for col in header[:8]] != fields:
            raise ValueError("expected EuRoC state_groundtruth_estimate0/data.csv")
        for row in rows:
            if not row:
                continue
            if len(row) < 8:
                raise ValueError("incomplete EuRoC row %s" % rows.line_num)
            yield Sample(int(row[0]), "euroc_reference", tuple(map(float, row[1:4])),
                         tuple(map(float, row[4:8])))


def _number(value):
    return float(value) if np.isfinite(value) else None


def _projection_check(t, xy, axis, course, speed, gaps, horizon=.5):
    """Hold speed, compare two direction assumptions against later observations.

    Predictions use only backward differences. Evaluation uses the first pose
    at or after the horizon, and its actual elapsed time, for both methods.
    """
    start = np.flatnonzero(np.isfinite(course) & np.isfinite(axis))
    target = np.searchsorted(t, t[start] + horizon - 1e-9)
    ok = target < len(t)
    start, target = start[ok], target[ok]
    run = np.cumsum(gaps)
    ok = (run[start] == run[target]) & (t[target] - t[start] <= horizon + .025)
    start, target = start[ok], target[ok]
    scores = {"horizon_s": horizon, "pairs": len(start)}
    for key, angle in (("axis", axis), ("course", course)):
        direction = np.column_stack((np.cos(angle[start]), np.sin(angle[start])))
        ahead = (t[target] - t[start]) * speed[start]
        delta = xy[target] - xy[start] - direction * ahead[:, None]
        err = np.linalg.norm(delta, axis=1)
        scores[key + "_median_error_m"] = float(np.median(err)) if len(err) else None
        scores[key + "_p95_error_m"] = float(np.percentile(err, 95)) if len(err) else None
    return scores


def analyze(samples, disk=None, max_gap=.25, min_speed=.2):
    """Signed horizontal distances to an optional *virtual* disk, not obstacle sensing."""
    samples = list(samples)
    if len(samples) < 2:
        raise ValueError("need at least two poses")
    if not all(np.isfinite(v) and v > 0 for v in (max_gap, min_speed)):
        raise ValueError("gap and speed thresholds must be finite and positive")
    if disk is not None:
        if len(disk) != 3 or not np.isfinite(disk).all() or disk[2] <= 0:
            raise ValueError("expected a virtual disk x y radius, in metres")
        disk = [float(x) for x in disk]
    frame = samples[0].frame
    if not isinstance(frame, str) or not frame.strip() or any(s.frame != frame for s in samples):
        raise ValueError("a single nonempty fixed frame is required")
    if any(not isinstance(s.ns, int) or s.ns < 0 for s in samples):
        raise ValueError("timestamps must be nonnegative integer nanoseconds")
    stamps = np.array([s.ns for s in samples], dtype=np.int64)
    # Subtract before converting epoch timestamps to float.
    dt = np.diff(stamps) / 1e9
    if (dt <= 0).any():
        raise ValueError("duplicate or out-of-order header timestamps")
    t = (stamps - stamps[0]) / 1e9
    pos = np.asarray([s.xyz for s in samples], dtype=float)
    q = np.asarray([s.wxyz for s in samples], dtype=float)
    if (pos.shape != (len(samples), 3) or q.shape != (len(samples), 4)
            or not np.isfinite(pos).all() or not np.isfinite(q).all()):
        raise ValueError("invalid pose")
    norm = np.linalg.norm(q, axis=1)
    if (np.abs(norm - 1) > .05).any():
        raise ValueError("expected near-unit quaternions")
    w, x, y, z = (q / norm[:, None]).T
    # Project body/sensor +X onto the local XY plane. No claim of nose alignment.
    dx = 1 - 2 * (y*y + z*z)
    dy = 2 * (x*y + w*z)
    axis = np.where(np.hypot(dx, dy) > 1e-6, np.arctan2(dy, dx), np.nan)
    xy = pos[:, :2]
    delta = np.diff(xy, axis=0)
    length = np.linalg.norm(delta, axis=1)
    valid = dt <= max_gap
    if not valid.any():
        raise ValueError("all pose intervals exceed max_gap")
    gaps = np.r_[False, ~valid]
    speed = np.r_[np.nan, np.where(valid, length/dt, np.nan)]
    course = np.r_[np.nan, np.arctan2(delta[:, 1], delta[:, 0])]
    course[np.nan_to_num(speed) < min_speed] = np.nan
    known = np.isfinite(course) & np.isfinite(axis)
    delta_angle = course[known] - axis[known]
    angles = np.abs(np.degrees((delta_angle + np.pi) % (2*np.pi) - np.pi))

    clearance = np.full(len(samples), np.nan)
    if disk is not None:
        relative = xy - disk[:2]
        swept = segment_clearance(relative[:-1], relative[1:], disk[2])
        clearance[0] = np.linalg.norm(relative[0]) - disk[2]
        # At gaps only the observed endpoint can be evaluated.
        clearance[1:] = np.where(valid, swept, np.linalg.norm(relative[1:], axis=1) - disk[2])

    metrics = dict(poses=len(samples), duration_s=float(t[-1]), gap_count=int(gaps.sum()),
                   path_xy_m=float(length[valid].sum()), moving_pairs=len(angles),
                   median_axis_course_deg=float(np.median(angles)) if len(angles) else None,
                   min_clearance_m=float(clearance.min()) if disk is not None else None,
                   projection=_projection_check(t, xy, axis, course, speed, gaps))
    frames = [dict(t=float(t[i]), xyz=pos[i].tolist(), axis=_number(axis[i]),
                   course=_number(course[i]), speed=_number(speed[i]), gap=bool(gaps[i]),
                   clearance=_number(clearance[i])) for i in range(len(samples))]
    return dict(schema="risknav.trajectory.v1", read_only=True, frame=frame,
                max_gap_s=max_gap, min_speed_mps=min_speed, virtual_disk=disk,
                metrics=metrics, frames=frames)
