"""Recreate the two large static assets from pinned inputs. No npm scripts."""
import base64, hashlib, io, json, pathlib, subprocess, sys, tarfile, tempfile, urllib.request
root=pathlib.Path(__file__).resolve().parents[1]
dest=root/'vendor/sf19-full'
dest.mkdir(exist_ok=True)
base=root/'vendor/sf19/source.tar.gz'
assert hashlib.sha256(base.read_bytes()).hexdigest()=='7a928bfcc6e2c326102fe3445160177c9331a32a996296b368c9b1338d0828f5'
url='https://registry.npmjs.org/stockfish/-/stockfish-19.0.0.tgz'
integrity='jDyYLbqNpboQcMs5HodTHI2CrKL74zkQWb1+sgoNXw5HI6avTblW4G0X7afFt3BBOc6VbTSkOV64EUxm/DWSpg=='
net='nn-1a298aa575a0.nnue'
with tempfile.TemporaryDirectory() as folder:
    tmp=pathlib.Path(folder)
    if len(sys.argv)>1: tgz=pathlib.Path(sys.argv[1])
    else:
        tgz=tmp/'npm.tgz'
        urllib.request.urlretrieve(url,tgz)
    if hashlib.sha512(tgz.read_bytes()).digest()!=base64.b64decode(integrity): raise ValueError('npm integrity')
    with tarfile.open(tgz) as pkg:
        for ext in ['js','wasm']:
            file='stockfish-19-single.'+ext
            (tmp/file).write_bytes(pkg.extractfile('package/bin/'+file).read())
    # Read initialized data without starting a search. Independently matched
    # against the official Stockfish network at tests.stockfishchess.org.
    subprocess.run(['node','-e',"""
const fs=require('fs'),mod=new WebAssembly.Module(fs.readFileSync('stockfish-19-single.wasm')),a={};
for(const i of WebAssembly.Module.imports(mod))a[i.name]=()=>0;
const memory=new WebAssembly.Instance(mod,{a}).exports.r.buffer;
fs.writeFileSync('net',Buffer.from(memory,36144,98511183));
"""],check=True,cwd=tmp)
    if hashlib.sha256((tmp/'net').read_bytes()).hexdigest()!='1a298aa575a085434d29027978dc36867fe9c5bcea9376654b7a8eba1e52dfc2': raise ValueError('network')
    # Same pinned gitHead as Lite. Reuse its source tree without its Lite net.
    import gzip
    with tarfile.open(base) as old, gzip.GzipFile(str(tmp/'source.tar.gz'),'wb',compresslevel=6,mtime=0) as gz, tarfile.open(fileobj=gz,mode='w',format=tarfile.GNU_FORMAT) as src:
        for entry in old:
            if entry.name.endswith('.nnue'): continue
            src.addfile(entry, old.extractfile(entry) if entry.isfile() else None)
        info=tarfile.TarInfo('stockfish.js/src/'+net)
        info.size=98511183
        with (tmp/'net').open('rb') as f: src.addfile(info,f)
    for name in ['stockfish-19-single.js','stockfish-19-single.wasm','source.tar.gz']:
        data=(tmp/name).read_bytes()
        print(hashlib.sha256(data).hexdigest(),len(data),name)
        (dest/name).write_bytes(data)
