"""Read-only preflight on the shared Linux host. No service credentials required."""
from pathlib import Path
import sys
import time
import shutil
import os


def check(ok, reason):
    if not ok:
        raise SystemExit('ERP deployment blocked: ' + reason)


def windows(now, path):
    if path.exists():
        for line in path.read_text().splitlines():
            if not line.strip() or line.startswith('#'):
                continue
            start, end = map(int, line.split())
            check(0 < start < end, 'invalid blackout')
            check(end <= now or start > now + 240, 'blackout')


def cpu():
    fields = Path('/proc/stat').read_text().splitlines()[0].split()
    values = list(map(int, fields[1:9]))
    return sum(values), values[3]


def memory():
    for line in Path('/proc/meminfo').read_text().splitlines():
        if line.startswith('MemAvailable:'):
            return int(line.split()[1]) // 1024
    raise SystemExit('MemAvailable unavailable')


def check_limits(free, reserve, available, recoverable, busy):
    check(free >= 4096 + reserve, 'disk')
    check(available >= 384 and available + recoverable >= 768, 'memory')
    check(0 <= busy < 60, 'cpu')


def main(stage, *ids):
    check(stage in ('before', 'after', 'start', 'restore'), 'unknown stage')
    reserve = int(os.environ.get('ERP_PULL_RESERVE_MIB', '2048')) if stage == 'before' else 0
    check(stage != 'before' or reserve >= 1024, 'invalid download reserve')
    recoverable = 0
    # Only count anonymous memory for previously verified ERP containers.
    for cid in ids:
        stats = Path('/sys/fs/cgroup/system.slice/docker-' + cid + '.scope/memory.stat')
        if not stats.exists():
            stats = Path('/sys/fs/cgroup/docker') / cid / 'memory.stat'
        values = dict(line.split() for line in stats.read_text().splitlines())
        recoverable += int(values['anon']) // 1048576
    root = os.environ.get('ERP_DOCKER_ROOT', '/var/lib/docker')
    samples = 12 if stage in ('before', 'after') else 0
    total, idle = cpu()
    for index in range(samples + 1):
        if index:
            time.sleep(5)
        if stage != 'restore':
            windows(time.time(), Path('blackouts'))
            check(not Path('hold').exists(), 'operator hold')
        end, rest = cpu()
        busy = 100 * (1 - (rest-idle)/(end-total)) if index else 0
        check_limits(shutil.disk_usage(root).free // 1048576, reserve,
                     memory(), recoverable, busy if index == samples else 0)


if __name__ == '__main__':
    main(*sys.argv[1:])
