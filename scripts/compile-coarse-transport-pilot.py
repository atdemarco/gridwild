"""Local-only A/B compiler. Uses the same native WSL scratch strategy as production."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import time


def digest(file):
    with Path(file).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def validate(file):
    with Path(file).open('rb') as stream:
        header = stream.read(127)
    if len(header) != 127 or header[:8] != b'PMTiles\x03':
        raise ValueError('Invalid PMTiles archive')
    for offset, length in [(8, 16), (24, 32), (40, 48), (56, 64)]:
        if struct.unpack_from('<Q', header, offset)[0] + struct.unpack_from('<Q', header, length)[0] > Path(file).stat().st_size:
            raise ValueError('Truncated PMTiles archive')


def main():
    plan_file = Path(sys.argv[1]).resolve(strict=True)
    root = plan_file.parent
    if root.name != 'coarse-transport-pilot-20261213-v001' or root.parent.name != 'usa-biodiversity':
        raise ValueError('Unexpected pilot workspace')
    plan = json.loads(plan_file.read_text())
    if plan['schema_version'] != 'gridwild.coarse-transport-pilot.v1':
        raise ValueError('Unexpected pilot plan')
    results = []
    for job in plan['jobs']:
        source = Path(job['source']).resolve(strict=True)
        output = Path(job['output']).resolve()
        if not output.is_relative_to(root) or output.suffix != '.pmtiles' or source.suffix != '.geojsonseq':
            raise ValueError('Invalid pilot source or destination')
        minimum, maximum = job['minimum_zoom'], job['maximum_zoom']
        if (minimum, maximum) not in [(0, 16), (10, 15)]:
            raise ValueError('Unexpected pilot zooms')
        if digest(source) != job['source_sha256']:
            raise ValueError('Pilot source changed')
        if shutil.disk_usage(root).free < 6000000000 + source.stat().st_size * 4:
            raise RuntimeError('Insufficient free disk space')
        receipt = output.with_suffix('.compile.json')
        if receipt.exists() and output.exists():
            old = json.loads(receipt.read_text())
            if (old['source_sha256'] == job['source_sha256'] and old['sha256'] == digest(output)
                    and old['minimum_zoom'] == minimum and old['maximum_zoom'] == maximum):
                validate(output)
                results.append(old)
                print(json.dumps({**old, 'reused': True}), flush=True)
                continue
        started = time.monotonic()
        with tempfile.TemporaryDirectory(prefix='gridwild-coarse-pilot-') as directory:
            native = Path(directory)
            input_file, output_file = native / 'input.geojsonseq', native / 'output.pmtiles'
            shutil.copyfile(source, input_file)
            if digest(input_file) != job['source_sha256']:
                raise ValueError('Native source copy differs')
            with output.with_suffix('.log').open('w') as log:
                subprocess.run([
                    'tippecanoe', '--quiet', '--force', '--minimum-zoom=' + str(minimum),
                    '--maximum-zoom=' + str(maximum), '--projection=EPSG:4326',
                    '--layer=gridwild_coarse_cells', '--no-feature-limit', '--no-tile-size-limit',
                    '--temporary-directory=' + str(native), '-o', str(output_file), str(input_file)
                ], env={**os.environ, 'TIPPECANOE_MAX_THREADS': '4'}, stdout=log, stderr=log, check=True)
            validate(output_file)
            partial = output.with_suffix('.partial')
            shutil.copyfile(output_file, partial)
            if digest(output_file) != digest(partial):
                raise ValueError('Copied archive differs')
            partial.replace(output)
        result = {**job, 'bytes': output.stat().st_size, 'sha256': digest(output),
                  'duration_seconds': round(time.monotonic() - started, 3)}
        receipt.write_text(json.dumps(result, indent=2) + '\n')
        results.append(result)
        print(json.dumps(result), flush=True)
    (root / 'compile-report.json').write_text(json.dumps(results, indent=2) + '\n')


if __name__ == '__main__':
    main()
