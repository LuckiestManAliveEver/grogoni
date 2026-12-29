"""Turns the Soko la Sauti prototype (one HTML file for claude.ai) into a module grogoni can host:
scoped CSS, markup, and the engine script as startMarket(root, runtime)."""
import re,sys,json,subprocess
src=open(sys.argv[1]).read();out=sys.argv[2]
head,body=src.split('<body',1);body='<body'+body
css=[m.group(1) for m in re.finditer(r'<style>(.*?)</style>',head+body,re.S)]
script=re.search(r'<script>\{(.*)\}</script>',body,re.S).group(1)
markup=re.sub(r'<style>.*?</style>','',body,flags=re.S)
markup=re.sub(r'<script.*?</script>','',markup,flags=re.S)
markup=re.sub(r'^<body[^>]*>','',markup.strip()).replace('</body></html>','').replace('</body>','').replace('</html>','')
markup=markup.replace('<claude-share></claude-share>','')
markup=re.sub(r'\n\s*\n','\n',markup).strip()

# ---- CSS scoping: every rule lives under .soko-market; body classes become root classes ----
ROOT='.soko-market'
def scope_sel(sel):
    sel=sel.strip()
    if not sel:return sel
    if sel in(':root','html','body','html,body'):return ROOT
    m=re.match(r'^(?:html\s+)?body((?:\.[\w-]+)*)(.*)$',sel)
    if m:return ROOT+m.group(1)+m.group(2)
    m=re.match(r'^(\.(?:away|open|selling|inside))\b(.*)$',sel)
    if m:return ROOT+m.group(1)+m.group(2)
    if sel.startswith('*'):return ROOT+' '+sel+','+ROOT
    return ROOT+' '+sel
def scope(css):
    o=[];i=0;n=len(css)
    while i<n:
        if css[i].isspace():o.append(css[i]);i+=1;continue
        if css.startswith('/*',i):j=css.index('*/',i)+2;o.append(css[i:j]);i=j;continue
        j=css.index('{',i);pre=css[i:j].strip()
        # matching brace
        d=0;k=j
        while True:
            if css[k]=='{':d+=1
            elif css[k]=='}':
                d-=1
                if d==0:break
            k+=1
        inner=css[j+1:k]
        if pre.startswith('@media') or pre.startswith('@supports'):o.append(pre+'{'+scope(inner)+'}')
        elif pre.startswith('@'):o.append(pre+'{'+inner+'}')
        else:o.append(','.join(scope_sel(s) for s in pre.split(','))+'{'+inner+'}')
        i=k+1
    return ''.join(o)
allcss=scope('\n'.join(css))
allcss=re.sub(r'@import[^;]*;','',allcss)

# ---- script: no globals beyond the root element it is given ----
def R(a,b,n=None):
    global script
    c=script.count(a)
    assert c and (n is None or c==n),(c,a)
    script=script.replace(a,b)
R("const $=i=>document.getElementById(i)","const $=i=>ROOT.querySelector('#'+i)",1)
R("document.body.classList","ROOT.classList")
R("document.querySelector('h1')","ROOT.querySelector('h1')",1)
R("document.documentElement.style.setProperty","ROOT.style.setProperty")
R("e.target===document.body","(e.target===document.body||e.target===ROOT)",1)
R("window.claude","claude")
R("addEventListener('keydown',e=>{","addEventListener('keydown',e=>{if(!ROOT.isConnected||ROOT.closest('[inert]'))return;",3)
js=("/* eslint-disable */\n// @generated from the Soko la Sauti prototype by scripts/build-market-engine.py. Edit the prototype,\n"
"// then regenerate; see docs/frontend/market.md.\n"
"import * as THREE from \"three\";\n"
"const MARKUP="+json.dumps(markup)+";\n"
"let started=null;\n"
"export function startMarket(ROOT,claude){if(started)return started;ROOT.classList.add('soko-market');ROOT.innerHTML=MARKUP;\n"
+script+"\nstarted=window.market;return started}\n")
# A typo in the prototype would only show as "The market could not load": refuse to write it.
check=subprocess.run(['node','--input-type=module','--check'],input=js,text=True,capture_output=True)
if check.returncode:sys.exit(check.stderr[:2000])
open(out+'/market-engine.js','w').write(js)
open(out+'/market.css','w').write("/* @generated from the Soko la Sauti prototype; every rule is scoped under .soko-market. */\n"+allcss+"\n/* Hosted in grogoni: the market fills the screen under any panel. */\n.soko-market{position:fixed;inset:0;z-index:0}\n")
print(len(js),len(allcss),markup.count('id="'))
