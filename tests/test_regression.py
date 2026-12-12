"""Offline unit tests load only pure functions; never initialize Firebase or Groq."""
import ast
import secrets
import os
import unittest
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
ROOT = Path(__file__).resolve().parents[1]

def load_function(file, name, context):
    node = next(n for n in ast.parse((ROOT / file).read_text()).body if isinstance(n, ast.FunctionDef) and n.name == name)
    node.decorator_list = []
    exec(compile(ast.Module(body=[node], type_ignores=[]), file, 'exec'), context)
    return context[name]

class RegressionTests(unittest.TestCase):
    def test_empty_festival_configuration(self):
        fn = load_function('predict.py', 'festival_proximity_multiplier', {'datetime':datetime, '_festival_dates':lambda:[]})
        self.assertEqual(fn('2026-11-06'), 1.0)

    def test_weather_uses_ist(self):
        fn = load_function('predict.py', 'get_weather_multiplier', {'datetime':datetime,'ZoneInfo':ZoneInfo})
        # 00:30 UTC is 06:00 IST, inside the morning window.
        timestamp = datetime.fromisoformat('2026-11-06T00:30:00+00:00').timestamp()
        self.assertEqual(fn('2026-11-06', {'list':[{'dt':timestamp,'pop':0.9,'main':{'temp':30}}]}), 0.65)
        self.assertEqual(fn('2026-11-06', {}), 1.0)

    def test_admin_denied_without_configuration(self):
        class Denied(Exception): pass
        fn = load_function('main.py','require_admin',{'os':os,'secrets':secrets,'Header':lambda default:default,'HTTPException':Denied})
        from unittest.mock import patch
        with patch.dict(os.environ, {'ADMIN_API_TOKEN':''}):
            with self.assertRaises(Denied): fn('anything')
        with patch.dict(os.environ, {'ADMIN_API_TOKEN':'synthetic-test-only'}):
            with self.assertRaises(Denied): fn('incorrect')
            fn('synthetic-test-only')

if __name__ == '__main__': unittest.main()
