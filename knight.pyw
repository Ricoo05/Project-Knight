"""Local Windows host for Project Knight. Accepts only a fixed set of commands from the packaged page."""
import os,sys,time,ctypes as C,json,traceback,math
from pathlib import Path
BASE=Path(__file__).resolve().parent
DEPS=BASE/'pydeps'
sys.dont_write_bytecode=True
sys.path.insert(0,str(DEPS))
sys.path.insert(1,str(BASE))
os.chdir(BASE)
os.environ['PYTHONNET_RUNTIME']='netfx'
dll_dir=os.add_dll_directory(str(DEPS))
user=C.WinDLL('user32',use_last_error=True)
kernel=C.WinDLL('kernel32',use_last_error=True)
C.windll.ole32.CoInitializeEx(None,2)
user.SetProcessDpiAwarenessContext(C.c_void_p(-4))
user.GetAsyncKeyState.restype=C.c_short
user.FindWindowW.restype=C.c_void_p
loader=C.WinDLL(str(DEPS/'WebView2Loader.dll'))
name='Project Knight   /   Holographic hand'
qa=sys.argv[1] if (BASE/'qa').is_dir() and len(sys.argv)>1 and sys.argv[1] in ('camera','preview','small','mini','ion','typing','live','table','atom','two','molecule','nucleus','proton','orbital','full','gesture','fit','compactLab') else ''
def log(msg):
    if qa:
        with open(BASE/'qa'/(qa+'.log'),'a',encoding='utf8') as f: print(str(msg),file=f)
def problem(title):
    message=title+'\n\n'+traceback.format_exc()[-1500:]
    if qa: log(message)
    else: user.MessageBoxW(None,message,name,16)
if not qa:
    kernel.CreateMutexW.restype=C.c_void_p
    mutex=kernel.CreateMutexW(None,1,'Local\\ProjectKnightStudio13')
    if C.get_last_error()==183:
        hwnd=user.FindWindowW(None,name)
        if hwnd:
            user.ShowWindow(C.c_void_p(hwnd),9)
            user.SetForegroundWindow(C.c_void_p(hwnd))
        sys.exit()

try:
    import clr
    for component in ['System','System.Drawing','System.Windows.Forms','Microsoft.Web.WebView2.Core','Microsoft.Web.WebView2.WinForms']:
        clr.AddReference(component)
    from System import IntPtr
    from System.Drawing import Color,Icon,Rectangle
    from System.IO import File
    from System.Windows.Forms import (Application,Form,FormBorderStyle,FormStartPosition,FormWindowState,DockStyle,Screen,Timer,AutoScaleMode)
    from Microsoft.Web.WebView2.WinForms import WebView2,CoreWebView2CreationProperties
    from Microsoft.Web.WebView2.Core import (CoreWebView2HostResourceAccessKind as Access,CoreWebView2PermissionState as Decision, CoreWebView2PermissionKind as Kind,CoreWebView2CapturePreviewImageFormat as Format)
except:
    problem('Unable to load the local Windows display.')
    sys.exit(1)
clock=time.monotonic
ORIGIN='https://project-knight.local/'
URL=ORIGIN+'index.html'+('?check='+qa if qa else '?fit=1' if '--fit' in sys.argv else '')
# Windows 64-bit INPUT union. Only mouse and virtual-key events are used.
class Event(C.Structure):
    _fields_=[('type',C.c_uint),('pad',C.c_uint),('dx',C.c_int),('dy',C.c_int),('data',C.c_int),('flags',C.c_uint),('time',C.c_uint),('extra',C.c_size_t)]
assert C.sizeof(Event)==40

class Studio:
    def __init__(self):
        self.armed=self.drag=self.mini=self.maximized=self.camera=False
        self.before_full=None
        self.beat=self.fresh=self.clicked=0
        self.web=self.keys=None
        self.start_time=clock()
        self.captured=False
        self.window=w=Form()
        w.Text=name
        w.Icon=Icon(str(BASE/'knight.ico'))
        w.FormBorderStyle=getattr(FormBorderStyle,'None')
        w.StartPosition=FormStartPosition.Manual
        w.AutoScaleMode=getattr(AutoScaleMode,'None')
        self.work=area=Screen.PrimaryScreen.WorkingArea
        self.home=Rectangle.Inflate(area,-int(area.Width/18),-int(area.Height/25))
        w.Bounds=self.home
        if qa:
            small=qa in ('small','compactLab')
            w.Bounds=Rectangle(-4300,25,1060 if small else 1600,676 if small else 944)
            w.ShowInTaskbar=False
        self.view=v=WebView2()
        v.Dock=DockStyle.Fill
        v.DefaultBackgroundColor=w.BackColor=Color.FromArgb(6,11,18)
        props=CoreWebView2CreationProperties()
        props.UserDataFolder=str(Path(os.getenv('LOCALAPPDATA'))/'Project Knight'/('QA' if qa else 'WebView'))
        props.AdditionalBrowserArguments='--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --autoplay-policy=no-user-gesture-required'
        v.CreationProperties=props
        v.CoreWebView2InitializationCompleted+=self.init
        w.Controls.Add(v)
        w.Shown+=self.shown
        w.Resize+=self.resized
        w.FormClosing+=self.closing
        self.guard=Timer()
        self.guard.Interval=32
        self.guard.Tick+=self.watch
    def shown(self,*_):
        try:
            self.guard.Start()
            self.initTask=self.view.EnsureCoreWebView2Async(None)
        except:
            problem('Could not start WebView2.')
            self.window.Close()
    def init(self,s,e):
        try:
            if not e.IsSuccess: raise RuntimeError(str(e.InitializationException))
            self.web=web=self.view.CoreWebView2
            ws=web.Settings
            ws.AreDefaultContextMenusEnabled=False
            ws.AreDevToolsEnabled=False
            ws.AreBrowserAcceleratorKeysEnabled=False
            ws.IsStatusBarEnabled=False
            ws.IsZoomControlEnabled=False
            ws.IsPinchZoomEnabled=False
            ws.IsSwipeNavigationEnabled=False
            ws.AreHostObjectsAllowed=False
            self.view.AllowExternalDrop=False
            web.SetVirtualHostNameToFolderMapping('project-knight.local',str(BASE/'site'),Access.DenyCors)
            web.NavigationStarting+=self.nav
            web.PermissionRequested+=self.permission
            web.NewWindowRequested+=self.popup
            web.WebMessageReceived+=self.received
            web.ProcessFailed+=self.failed
            self.start_time=clock()
            web.Navigate(URL)
            log('Navigating '+URL)
        except:
            problem('Unable to open Project Knight.')
            self.window.Close()
    def nav(self,s,e):
        if e.Uri!=URL: e.Cancel=True
        self.full_view(False)
        self.stop()
        self.camera=False
    def permission(self,s,e):
        e.SavesInProfile=False
        e.State=Decision.Allow if e.Uri.startswith(ORIGIN) and e.PermissionKind==Kind.Camera else Decision.Deny
    def popup(self,s,e): e.Handled=True
    def failed(self,s,e):
        self.full_view(False)
        self.release()
        if self.keys:self.keys.hide()
        self.armed=False
        log(e.ProcessFailedKind)
    def send(self,txt):
        if self.web and not self.view.IsDisposed:self.web.PostWebMessageAsString(txt)
    def resized(self,*_):
        if self.window.WindowState==FormWindowState.Minimized:self.stop()
    def closing(self,*_):
        self.guard.Stop()
        self.release()
        if self.keys:self.keys.close()
        self.view.Dispose()
    def watch(self,*_):
        try:
            t=clock()
            if self.armed and (t-self.beat>.62 or t-self.fresh>2 or user.GetAsyncKeyState(27)<0):self.stop()
            if self.drag and t-self.fresh>.23:
                self.release()
                self.send('cancel')
            if qa and t-self.start_time>(12 if qa=='camera' else 5):
                if not self.web or t-self.start_time>19:self.window.Close()
                elif not self.captured:
                    self.captured=True
                    self.check=self.web.ExecuteScriptAsync('JSON.stringify([document.body.innerText, window.report])')
                    self.stream=File.Create(str(BASE/'qa'/(qa+'.png')))
                    self.task=self.web.CapturePreviewAsync(Format.Png,self.stream)
                elif self.task.IsCompleted and self.check.IsCompleted:
                    self.stream.Close()
                    log(self.check.Result)
                    self.window.Close()
        except:
            log(traceback.format_exc())
            self.release()
            self.armed=False
            if qa:self.window.Close()
    def full_view(self,value):
        w=self.window
        if value and not self.mini and not self.armed and self.before_full is None:
            self.before_full=w.Bounds
            if not qa:w.Bounds=Screen.FromControl(w).Bounds
        elif not value and self.before_full is not None:
            w.Bounds=self.before_full
            self.before_full=None
    def compact(self,value):
        if self.mini==value:return
        w=self.window
        if not self.mini and not self.maximized:self.home=w.Bounds
        self.mini=value
        w.TopMost=value and not qa
        if value:
            width=int(min(w.DeviceDpi/96*292,self.work.Width*.36))
            height=int(width*1.27)
            w.Bounds=Rectangle(-4100 if qa else self.work.Right-width-16,self.work.Bottom-height-16,width,height)
        else:w.Bounds=self.work if self.maximized else self.home
        self.send('mini' if value else 'studio')
    def release(self):
        if self.drag:
            self.drag=False
            self.mouse(4)
    def stop(self):
        self.release()
        if self.keys:self.keys.hide()
        if self.armed:
            self.armed=False
            self.send('off')
    def mouse(self,flags,x=0,y=0,wheel=0):
        if qa:
            log(('test',flags,x,y,wheel))
            return True
        frame=Event(dx=x,dy=y,data=wheel,flags=flags)
        ok=user.SendInput(1,C.byref(frame),40)==1
        if not ok:self.send('blocked')
        return ok
    def click(self,right):
        down,up=(8,16) if right else (2,4)
        if qa:
            log(('click',down,up))
            return
        pair=(Event*2)(Event(flags=down),Event(flags=up))
        sent=user.SendInput(2,C.byref(pair),40)
        if sent==1:self.mouse(up)
        if sent!=2:self.send('blocked')
    def zoom(self,direction):
        # A single ordered Ctrl + wheel + release sequence. Never release a physical Ctrl.
        if qa:
            log(('zoom',direction))
            return
        if user.GetAsyncKeyState(17)<0:return
        from keypanel import KeyEvent
        ctrl=lambda flags:Event.from_buffer_copy(KeyEvent(type=1,key=17,scan=29,flags=flags))
        batch=(Event*3)(ctrl(0),Event(flags=0x800,data=120 if direction>0 else -120),ctrl(2))
        sent=user.SendInput(3,C.byref(batch),40)
        if 0<sent<3:user.SendInput(1,C.byref(batch[2]),40)
        if sent!=3:self.send('blocked')
    def received(self,s,e):
        try:
            if e.Source==URL:self.handle(json.loads(e.WebMessageAsJson))
        except:
            log(traceback.format_exc())
            self.stop()
    def handle(self,m):
        cmd=m['op']
        t=clock()
        w=self.window
        if cmd=='log':log(m)
        elif cmd in ('fullscreen','restore'):self.full_view(cmd=='fullscreen')
        elif cmd=='moveWindow':
            if (self.mini or not self.maximized) and not self.drag:
                user.ReleaseCapture()
                user.SendMessageW(C.c_void_p(w.Handle.ToInt64()),161,2,0)
        elif cmd=='max' and not self.mini:
            if not self.maximized:self.home=w.Bounds
            self.maximized=not self.maximized
            w.Bounds=self.work if self.maximized else self.home
        elif cmd=='min':
            self.stop()
            w.WindowState=FormWindowState.Minimized
        elif cmd=='close':w.Close()
        elif cmd=='cameraOn':self.camera=True
        elif cmd=='cameraOff':
            self.stop()
            self.camera=False
        elif cmd=='studio':
            self.stop()
            self.compact(False)
            w.Activate()
        elif cmd=='mini':self.compact(True)
        elif cmd=='flip' and self.mini:
            w.Left=16 if w.Left>self.work.Width//2 else self.work.Right-w.Width-16
        elif cmd=='off':self.stop()
        elif cmd=='release':self.release()
        elif cmd=='beat':
            self.beat=t
            if m['valid']:self.fresh=t
        elif cmd=='on':
            if qa or not self.camera or t-self.fresh>.20 or w.WindowState==FormWindowState.Minimized:self.send('off')
            else:
                self.armed=True
                self.compact(True)
                self.send('on')
        elif cmd=='keys' and (self.armed or qa=='typing'):
            if not self.keys:
                from keypanel import Keyboard
                self.keys=Keyboard(self.work,qa)
            self.keys.toggle()
        elif self.camera and self.armed and t-self.fresh<.2 and self.mini and w.WindowState!=FormWindowState.Minimized:
            if cmd=='move':
                x,y=float(m['x']),float(m['y'])
                if math.isfinite(x+y):self.mouse(0x8001,*[round(max(0,min(1,i))*65535) for i in [x,y]])
            elif cmd in ('left','right') and not self.drag and t-self.clicked>.115:
                self.clicked=t
                self.click(cmd=='right')
            elif cmd=='down' and not self.drag:self.drag=self.mouse(2)
            elif cmd=='scroll' and not self.drag:self.mouse(0x800,wheel=120 if m['dir']>0 else -120)
            elif cmd=='zoom' and not self.drag:self.zoom(m['dir'])

if __name__=='__main__':
    try:
        Application.EnableVisualStyles()
        app=Studio()
        Application.Run(app.window)
    except:
        problem('Unable to launch Project Knight.')
