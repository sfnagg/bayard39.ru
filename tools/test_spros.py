"""Проверки замера ядра без сетевых запросов и ключей Яндекса."""
import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import call, patch
from urllib.error import HTTPError

from tools import spros


def error(status=429, retry=None):
    headers = {'Retry-After': retry} if retry else {}
    return HTTPError('https://example.org', status, 'Ошибка', headers, None)


class TestSpros(unittest.TestCase):
    def setUp(self):
        config = {'YANDEX_KEY': 'test', 'YANDEX_FOLDER_ID': 'test'}
        self.enterContext(patch.object(spros, 'config', return_value=config))
        self.send = self.enterContext(patch('urllib.request.urlopen'))
        self.sleep = self.enterContext(patch('time.sleep'))
        self.enterContext(contextlib.redirect_stderr(io.StringIO()))

    def test_retry_after(self):
        self.send.side_effect = [error(retry='8'), error(retry='bad'), io.BytesIO(b'{}')]
        self.assertEqual(spros.wordstat('пример'), {})
        self.assertEqual(self.sleep.call_args_list, [call(8), call(5)])

    def test_retry_date(self):
        with patch('time.time', return_value=0):
            self.assertEqual(spros.retry_delay('Thu, 01 Jan 1970 00:00:10 GMT', 2), 10)

    def test_retry_limit(self):
        self.send.side_effect = [error() for _ in range(4)]
        with self.assertRaises(HTTPError):
            spros.serp('пример')
        self.assertEqual(self.send.call_count, 4)
        self.assertEqual(self.sleep.call_args_list, [call(2), call(5), call(12)])

    def test_no_retry(self):
        self.send.side_effect = [error(403), error(retry='120')]
        for _ in range(2):
            with self.assertRaises(HTTPError):
                spros.wordstat('пример')
        self.sleep.assert_not_called()

    def test_incomplete_measurement(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(tmp)
        self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        self.enterContext(patch('sys.argv', ['spros.py']))
        self.enterContext(patch.object(spros, 'YADRO', Path('yadro.csv')))
        self.enterContext(patch.object(spros, 'wordstat', return_value={}))
        self.enterContext(patch.object(spros, 'serp', side_effect=[error(), []]))
        for name in ('yadro.csv', 'spros.json'):
            Path(name).write_text('запрос\nодин\nдва\n', encoding='utf-8', newline='\n')
        with self.assertRaises(SystemExit) as result:
            spros.main()
        self.assertEqual(result.exception.code, 2)
        for name in ('yadro.csv', 'spros.json'):
            self.assertEqual(Path(name).read_text(encoding='utf-8'), 'запрос\nодин\nдва\n')
        partial = json.loads(Path('spros.partial.json').read_text(encoding='utf-8'))
        self.assertEqual(list(partial), ['два'])
