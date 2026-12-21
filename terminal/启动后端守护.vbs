' startWorld 8095 后端常驻守护（无窗口后台运行）
' 双击或放到开机启动目录即可；守护会自动拉起/重启真实后端。
Set ws = CreateObject("WScript.Shell")
pyw = "D:\Strata\start World\terminal\.venv\Scripts\pythonw.exe"
scr = "D:\Strata\start World\terminal\backend_guard.py"
If Not CreateObject("Scripting.FileSystemObject").FileExists(pyw) Then
  pyw = "D:\Strata\polystrata\terminal\.venv\Scripts\pythonw.exe"
  scr = "D:\Strata\polystrata\terminal\backend_guard.py"
End If
ws.Run """" & pyw & """ """ & scr & """", 0, False
