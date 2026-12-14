"""Compile one shard at a time on WSL's native filesystem, then verify its copy.

Only working-file placement changes; projection, zooms, layers and feature limits
match the original national compiler. Existing published objects are untouched.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import time


def digest(file):
    value = hashlib.sha256()
    with Path(file).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def validate_archive(file):
    file = Path(file)
    with file.open('rb') as stream:
        header = stream.read(127)
    if len(header) != 127 or header[:8] != b'PMTiles\x03':
        raise ValueError('Invalid PMTiles header')
    for start, length in [(8, 16), (24, 32), (40, 48), (56, 64)]:
        offset = struct.unpack_from('<Q', header, start)[0]
        size = struct.unpack_from('<Q', header, length)[0]
        if offset + size > file.stat().st_size:
            raise ValueError('Truncated PMTiles archive')


def checked_job(job, root):
    root = Path(root).resolve(strict=True)
    source = Path(job['source']).resolve(strict=True)
    output = Path(job['output']).resolve()
    if not source.is_relative_to(root) or not output.is_relative_to(root):
        raise ValueError('Tile job escapes its region assets')
    if source == output or source.suffix != '.geojsonseq' or output.suffix != '.pmtiles':
        raise ValueError('Invalid source/output paths')
    by_bin = job.get('transport_layout') == 'gridwild.coarse-transport.by-bin.v1'
    if job.get('transport_layout') and not by_bin:
        raise ValueError('Unexpected national transport layout')
    allowed = [
        ('gridwild_cells', 14, 19), ('gridwild_coarse_cells', 0, 16)
    ] if not by_bin else [('gridwild_coarse_cells', 10, 15)]
    if (job['layer'], job['minimum_zoom'], job['maximum_zoom']) not in allowed:
        raise ValueError('Unexpected national tile settings')
    return source, output


def compile_job(job, root, threads=4, minimum_free_bytes=6000000000):
    source, output = checked_job(job, root)
    # /tmp and /mnt/c share the laptop's physical disk. Account for the native
    # input, output and compiler temporary files before allocating them.
    required = minimum_free_bytes + source.stat().st_size * 4
    if shutil.disk_usage(root).free < required:
        raise RuntimeError('Insufficient host disk space for native tile workspace')
    started = time.monotonic()
    output.parent.mkdir(parents=True, exist_ok=True)
    partial = output.with_name(output.name + '.native-partial')
    with tempfile.TemporaryDirectory(prefix='gridwild-national-tiles-') as temporary:
        work = Path(temporary)
        native_source = work / source.name
        native_output = work / output.name
        shutil.copyfile(source, native_source)
        if digest(native_source) != digest(source):
            raise RuntimeError('Native input copy differs from source')
        subprocess.run([
            'tippecanoe', '--quiet', '--force',
            '--minimum-zoom=' + str(job['minimum_zoom']),
            '--maximum-zoom=' + str(job['maximum_zoom']),
            '--projection=EPSG:4326', '--layer=' + job['layer'],
            '--no-feature-limit', '--no-tile-size-limit',
            '--temporary-directory=' + str(work),
            '-o', str(native_output), str(native_source)
        ], env={**os.environ, 'TIPPECANOE_MAX_THREADS': str(threads)}, check=True)
        validate_archive(native_output)
        try:
            shutil.copyfile(native_output, partial)
            validate_archive(partial)
            if digest(native_output) != digest(partial):
                raise RuntimeError('Copied PMTiles differs from native output')
            partial.replace(output)
        finally:
            partial.unlink(missing_ok=True)
    print(json.dumps({'stage':'national-native-shard-complete', 'file':str(output),
                      'bytes':output.stat().st_size,
                      'duration_seconds':round(time.monotonic()-started, 3)}), flush=True)


def assert_idle_root(root, proc_root=Path('/proc')):
    root = str(Path(root).resolve(strict=True)) + '/'
    for process in proc_root.glob('[0-9]*/cmdline'):
        try:
            command = process.read_bytes().split(b'\0')
        except (FileNotFoundError, PermissionError, ProcessLookupError):
            continue
        if not command:
            continue
        program = Path(os.fsdecode(command[0])).name
        native_compiler = (program in ['python', 'python3'] and b'--plan' in command and
                           any(Path(os.fsdecode(arg)).name == 'compile-national-tiles.py' for arg in command))
        if (program in ['bash', 'tippecanoe'] or native_compiler) and root in os.fsdecode(b' '.join(command)):
            raise RuntimeError('A compiler for this build is still active')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--plan')
    parser.add_argument('--assert-idle-root')
    args = parser.parse_args()
    if args.assert_idle_root:
        assert_idle_root(args.assert_idle_root)
        return
    if not args.plan:
        parser.error('--plan or --assert-idle-root is required')
    plan = json.loads(Path(args.plan).read_text())
    if plan.get('schema_version') != 'gridwild.native-tile-jobs.v1':
        raise ValueError('Unsupported compile plan')
    jobs = plan['jobs']
    outputs = [checked_job(job, plan['asset_root'])[1] for job in jobs]
    if len(set(outputs)) != len(outputs):
        raise ValueError('Duplicate tile destinations')
    for job in jobs:
        compile_job(job, plan['asset_root'], minimum_free_bytes=plan['minimum_free_bytes'])


if __name__ == '__main__':
    main()
