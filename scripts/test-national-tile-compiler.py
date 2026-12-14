"""Run in WSL: python3 scripts/test-national-tile-compiler.py."""
import importlib.util
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import unittest
from unittest import mock
import os
import gzip


def archive_content(file):
    data = Path(file).read_bytes()
    def section(offset, length):
        start = struct.unpack_from('<Q', data, offset)[0]
        size = struct.unpack_from('<Q', data, length)[0]
        return data[start:start+size]
    metadata = json.loads(gzip.decompress(section(24,32)))
    # Tippecanoe records absolute working paths in these provenance fields.
    # All data-bearing metadata, directories, headers and tile bytes must match.
    for key in ['name','description','generator_options']:
        metadata.pop(key, None)
    return (data[72:127],section(8,16),section(40,48),section(56,64),metadata)

spec = importlib.util.spec_from_file_location('compiler', Path(__file__).with_name('compile-national-tiles.py'))
compiler = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compiler)


class CompilerChecks(unittest.TestCase):
    def setUp(self):
        base = Path(__file__).resolve().parent.parent / '.netlify'
        self.temporary = tempfile.TemporaryDirectory(prefix='native-compiler-test-', dir=base)
        self.root = Path(self.temporary.name).resolve()
        assert self.root.is_relative_to(base.resolve()) and self.root.name.startswith('native-compiler-test-')
        self.addCleanup(self.temporary.cleanup)
        self.source = self.root / 'sample.geojsonseq'
        self.source.write_text(json.dumps({'type':'Feature','properties':{'count':7,'ix':-1,'iy':2},'geometry':{'type':'Polygon','coordinates':[[[-77,39],[-76.9999,39],[-76.9999,39.0001],[-77,39.0001],[-77,39]]]}})+'\n')
        self.output = self.root / 'map.pmtiles'
        self.job = {'source':str(self.source),'output':str(self.output),'layer':'gridwild_coarse_cells','minimum_zoom':0,'maximum_zoom':16}

    def test_paths_cannot_escape_region(self):
        with self.assertRaisesRegex(ValueError,'escapes'):
            compiler.checked_job({**self.job,'output':str(self.root.parent/'escaped.pmtiles')},self.root)

    def test_handoff_detects_native_copy_phase_but_ignores_its_own_probe(self):
        proc = self.root / 'proc'
        (proc/'123').mkdir(parents=True)
        command = proc/'123/cmdline'
        command.write_bytes(b'python3\0/scripts/compile-national-tiles.py\0--plan\0' + os.fsencode(self.root/'native-compile.json') + b'\0')
        with self.assertRaisesRegex(RuntimeError,'still active'):
            compiler.assert_idle_root(self.root, proc)
        command.write_bytes(b'python3\0/scripts/compile-national-tiles.py\0--assert-idle-root\0' + os.fsencode(self.root) + b'\0')
        compiler.assert_idle_root(self.root, proc)

    def test_layer_and_zooms_cannot_change(self):
        with self.assertRaisesRegex(ValueError,'settings'):
            compiler.checked_job({**self.job,'maximum_zoom':15},self.root)

    def test_zoom_specific_transport_requires_an_explicit_known_contract(self):
        job = {**self.job, 'minimum_zoom':10, 'maximum_zoom':15}
        with self.assertRaisesRegex(ValueError,'settings'):
            compiler.checked_job(job,self.root)
        compiler.checked_job({**job,'transport_layout':'gridwild.coarse-transport.by-bin.v1'},self.root)
        with self.assertRaisesRegex(ValueError,'layout'):
            compiler.checked_job({**job,'transport_layout':'unknown'},self.root)

    def test_incomplete_archive_rejected(self):
        header = bytearray(127)
        header[:8] = b'PMTiles\x03'
        struct.pack_into('<Q',header,56,127)
        struct.pack_into('<Q',header,64,100)
        self.output.write_bytes(header)
        with self.assertRaisesRegex(ValueError,'Truncated'):
            compiler.validate_archive(self.output)

    def test_disk_reserve_checked_before_compilation(self):
        with mock.patch.object(compiler.shutil,'disk_usage',return_value=type('Usage',(),{'free':0})()):
            with self.assertRaisesRegex(RuntimeError,'disk space'):
                compiler.compile_job(self.job,self.root)
        self.assertFalse(self.output.exists())

    def test_native_compile_preserves_legacy_tile_payloads_and_data_metadata(self):
        subprocess.run(['tippecanoe','--quiet','--force','--minimum-zoom=0','--maximum-zoom=16','--projection=EPSG:4326','--layer=gridwild_coarse_cells','--no-feature-limit','--no-tile-size-limit','-o',str(self.output),str(self.source)],env={**os.environ,'TIPPECANOE_MAX_THREADS':'2'},check=True)
        previous = archive_content(self.output)
        compiler.compile_job(self.job,self.root)
        self.assertEqual(archive_content(self.output),previous)

    def test_failed_copy_preserves_previous_archive(self):
        self.output.write_bytes(b'previous archive stays untouched')
        copy = compiler.shutil.copyfile
        def corrupt(source,destination):
            result = copy(source,destination)
            if str(destination).endswith('.native-partial'):
                with Path(destination).open('ab') as stream:
                    stream.write(b'changed')
            return result
        with mock.patch.object(compiler.shutil,'copyfile',side_effect=corrupt):
            with self.assertRaisesRegex(RuntimeError,'differs from native'):
                compiler.compile_job(self.job,self.root)
        self.assertEqual(self.output.read_bytes(),b'previous archive stays untouched')
        self.assertFalse(self.output.with_name(self.output.name+'.native-partial').exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)
