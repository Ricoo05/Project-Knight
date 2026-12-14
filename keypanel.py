"""An on-screen keyboard for the air pointer. No text capture, clipboard or key hooks."""
import ctypes as C
from System.Drawing import Bitmap, Color, Font, FontStyle, GraphicsUnit, Rectangle, SolidBrush
from System.Drawing.Text import TextRenderingHint
from System.Windows.Forms import (AutoScaleMode,Form,FormBorderStyle,FormStartPosition,TextFormatFlags,TextRenderer)
from System.Drawing.Imaging import ImageFormat
from pathlib import Path
u=C.WinDLL('user32',use_last_error=True)
class KeyEvent(C.Structure):
    _fields_=[('type',C.c_uint),('pad',C.c_uint),('key',C.c_ushort),('scan',C.c_ushort),('flags',C.c_uint),('time',C.c_uint),('unused',C.c_byte*20)]
assert C.sizeof(KeyEvent)==40
def emit(keys,dry=False):
    events=[]
    for rev,group in [(0,keys),(2,reversed(keys))]:
        for k in group:
            ext = k in (0x5B,0xA5,0xA3,0x2D,0x2E,0x21,0x22,0x23,0x24,0x25,0x26,0x27,0x28,173,174,175,179)
            events.append(KeyEvent(type=1,key=k,scan=u.MapVirtualKeyW(k,0),flags=rev|int(ext)))
    data=(KeyEvent*len(events))(*events)
    if dry:return [(f.key,f.flags) for f in data]
    return u.SendInput(len(events),C.byref(data),40)==len(events)
keys={'Esc':27,'Tab':9,'Enter':13,'Back':8,'Space':32,'Shift':16,'Ctrl':17,'Alt':18,'Start':91,
      'Del':46,'Home':36,'End':35,'PgUp':33,'PgDn':34,'←':37,'↑':38,'→':39,'↓':40,
      'Mute':173,'Vol −':174,'Vol +':175,'Play':179,
      ',':188,'.':190,'/':191,';':186,"'":222,'[':219,']':221,'-':189,'=':187,'\\':220,'~':192}
keys.update({'F'+str(n):111+n for n in range(1,13)})
actions={'Switch':[18,9],'Desktop':[91,68],'Apps':[91,9],'Copy':[17,67],'Paste':[17,86],'Undo':[17,90],'All':[17,65]}
mods=('Ctrl','Alt','Shift')
shifted=dict(zip('1234567890-=[]\\;\',./','!@#$%^&*()_+{}|:"<>?'))
rows=[
 ['Start','Switch','Desktop','Apps','Copy','Paste','Undo','All','Mute','Vol −','Vol +','Move','Hide'],
 ['Esc']+list('1234567890-=')+['Back'],
 ['Tab']+list('QWERTYUIOP[]')+['\\'],
 ['Ctrl']+list("ASDFGHJKL;'")+['Enter'],
 ['Shift']+list('ZXCVBNM,./')+['↑','Del'],
 ['Fn','Alt','Home','End','Space','PgUp','PgDn','←','↓','→']
]
sizes={'Space':5,'Shift':1.9,'Ctrl':1.5,'Tab':1.45,'Back':1.5,'Enter':1.9}
def col(hexstr):return Color.FromArgb(*bytes.fromhex(hexstr))
class Keyboard:
    def __init__(self,area,qa=''):
        self.qa=qa
        self.area=area
        self.visible=False
        self.upper=False
        self.fn=False
        self.active=[]
        self.hover=self.down=None
        self.frm=f=Form()
        f.AutoScaleMode=getattr(AutoScaleMode,'None')
        f.FormBorderStyle=getattr(FormBorderStyle,'None')
        f.StartPosition=FormStartPosition.Manual
        f.ShowInTaskbar=False
        f.TopMost=True
        f.Text='Project Knight keyboard'
        f.BackColor=col('091520')
        width=int(area.Width*.708)
        self.step=int(min(area.Height*.064,width/17))
        self.gap=max(3,int(self.step*.083))
        self.h=self.step*6+self.gap*2
        self.left=-3600 if qa else 16
        self.bottom=area.Bottom-16-self.h
        f.Bounds=Rectangle(self.left,self.bottom,width,self.h)
        self.font=Font('Segoe UI',float(max(12,int(self.step*.3))),FontStyle.Regular,GraphicsUnit.Pixel)
        self.sm=Font('Segoe UI',float(max(11,int(self.step*.245))),FontStyle.Regular,GraphicsUnit.Pixel)
        self.colors=[col(h) for h in ['162634','0B1D2A','28516A','62D9F2','ECF4FC','92D9E9','051523']]
        self.brush=[SolidBrush(c) for c in self.colors[:4]]
        self.layout()
        f.Paint+=self.paint
        f.MouseDown+=self.press
        f.MouseUp+=self.tap
        f.MouseMove+=self.motion
        f.MouseLeave+=self.leave
        self.hwnd=C.c_void_p(f.Handle.ToInt64())
        style=u.GetWindowLongW(self.hwnd,-20)
        u.SetWindowLongW(self.hwnd,-20,style|0x08000000|0x00000080)
    def layout(self):
        self.boxes=[]
        for j,rr in enumerate(rows):
            row=['Esc']+['F'+str(n) for n in range(1,13)]+['Back'] if self.fn and j==1 else rr
            unit=(self.frm.Width-self.gap*2)/sum(sizes.get(k,1) for k in row)
            x=self.gap
            for k in row:
                width=unit*sizes.get(k,1)
                self.boxes.append((k,Rectangle(round(x+self.gap*.5),int(self.gap*1.5)+j*self.step,round(width)-self.gap,self.step-self.gap)))
                x+=width
    def paint(self,s,e):
        g=e.Graphics
        g.TextRenderingHint=TextRenderingHint.ClearTypeGridFit
        flags=TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix|TextFormatFlags.NoPadding
        for k,r in self.boxes:
            if not r.IntersectsWith(e.ClipRectangle):continue
            on=k in self.active or self.down==k or k=='Fn' and self.fn
            aux=k in actions or k in keys or len(k)>1
            lit=self.hover==k
            g.FillRectangle(self.brush[3 if on else 2 if lit else 1 if aux else 0],r)
            label=shifted.get(k,k) if 'Shift' in self.active else k
            TextRenderer.DrawText(g,label,self.sm if len(label)>1 else self.font,r,self.colors[6 if on else 5 if aux else 4],flags)
    def hit(self,e):
        return next((k for k,r in self.boxes if r.Contains(e.Location)),None)
    def refresh(self,k):
        for entry,box in self.boxes:
            if entry==k:self.frm.Invalidate(box)
    def press(self,s,e):
        self.down=self.hit(e)
        self.refresh(self.down)
    def motion(self,s,e):
        k=self.hit(e)
        if self.hover==k:return
        last,self.hover=self.hover,k
        self.refresh(last);self.refresh(k)
    def leave(self,*_):
        last,self.hover=self.hover,None
        self.refresh(last)
    def tap(self,s,e):
        k=self.hit(e)
        last,self.down=self.down,None
        self.refresh(last)
        if not k or k!=last:return
        if k=='Move':
            self.upper=not self.upper
            u.SetWindowPos(self.hwnd,-1,self.left,16 if self.upper else self.bottom,0,0,17)
        elif k=='Hide':self.hide()
        elif k=='Fn':
            self.fn=not self.fn
            self.layout()
        elif k in mods:
            if k in self.active:self.active.remove(k)
            else:self.active.append(k)
        else:
            code=keys[k] if k in keys else ord(k) if len(k)==1 else None
            combo=actions[k] if k in actions else [keys[m] for m in self.active]+[code]
            if None not in combo:emit(combo,bool(self.qa))
            self.active.clear()
        self.frm.Invalidate()
    def toggle(self):
        if self.visible:
            self.hide();return
        self.visible=True
        u.ShowWindow(self.hwnd,4)
        u.SetWindowPos(self.hwnd,-1,0,0,0,0,19)
        self.frm.Refresh()
        if self.qa:
            b=Bitmap(self.frm.Width,self.frm.Height)
            self.frm.DrawToBitmap(b,self.frm.ClientRectangle)
            b.Save(str(Path(__file__).resolve().parent/'qa'/'keys.png'),ImageFormat.Png)
            b.Dispose()
    def hide(self):
        if self.visible:u.ShowWindow(self.hwnd,0)
        self.visible=False
        self.active.clear()
        self.hover=self.down=None
    def close(self):
        self.hide()
        for b in self.brush:b.Dispose()
        self.font.Dispose();self.sm.Dispose();self.frm.Dispose()
