import os, tempfile, secrets, subprocess, time, socket, urllib.request as http, urllib.error, json
from pathlib import Path
os.chdir(Path(__file__).resolve().parent/'pb36')
subprocess.run(['node','--check','engine.js'],check=True)
for f in Path('.').glob('*.py'):
    compile(f.read_bytes(),str(f),'exec')
with tempfile.TemporaryDirectory() as d:
    Path(d,'password').write_text(secrets.token_hex(32))
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        port=s.getsockname()[1]
    import sys
    p=subprocess.Popen([sys.executable,'-m','uvicorn','server:app','--host','127.0.0.1','--port',str(port)],env=dict(os.environ,PB_HOME=d))
    base=f'http://127.0.0.1:{port}/planbook/'
    def test(path,status=200,headers=None):
        try:
            r=http.urlopen(http.Request(base+path,data=None if headers is None else b'{}',headers=headers or {}),timeout=3)
        except urllib.error.HTTPError as e:
            r=e
        if r.code!=status: raise RuntimeError((path,r.code,r.read()[:120]))
        return r.read()
    try:
        for _ in range(100):
            if p.poll() is not None:raise RuntimeError('startup failed')
            try:
                with socket.create_connection(('127.0.0.1',port)):break
            except OSError:time.sleep(.1)
        for path in ('','admin/'):
            if test(path)!=Path('index.html').read_bytes():raise RuntimeError('page mismatch')
        h={'x-planbook':'3'}
        test('api/list',403,{})
        test('api/list',401,dict(h,**{'x-view':'admin'}))
        test('api/remove',403,h)
        if json.loads(test('api/list',200,h))!=[]:raise RuntimeError('unexpected data')
    finally:
        p.terminate()
        p.wait(timeout=10)
