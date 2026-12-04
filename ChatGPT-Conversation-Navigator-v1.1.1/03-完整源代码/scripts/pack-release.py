#!/usr/bin/env python3
"""Current release entry point; the v1.1.0 packer validates actual evidence."""
import runpy
from pathlib import Path
runpy.run_path(str(Path(__file__).with_name('pack-release-110.py')),run_name='__main__')
