' Start het pixelkantoor onzichtbaar op de achtergrond en open de pagina in een eigen venster.
' Dat venster heeft geen tabbladen of adresbalk: links die je ergens anders opent, komen er dus niet in terecht.
' Draait de server al, dan opent alleen het venster.
' Optioneel argument: het pad van de pagina, bijvoorbeeld /3d/ voor de 3D-versie.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
page = "/"
If WScript.Arguments.Count > 0 Then page = WScript.Arguments(0)
url = "http://localhost:4777" & page

If Not ServerUp() Then
  sh.Run """C:\Program Files\nodejs\node.exe"" """ & dir & "\server.mjs""", 0, False
  For i = 1 To 40
    WScript.Sleep 250
    If ServerUp() Then Exit For
  Next
End If

' Chrome of anders Edge als app-venster; zonder die twee gewoon de standaardbrowser.
browser = AppPath("chrome.exe")
If browser = "" Then browser = AppPath("msedge.exe")
If browser <> "" Then
  sh.Run """" & browser & """ --app=" & url, 1, False
Else
  sh.Run url
End If

Function ServerUp()
  ServerUp = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 500, 500, 1000, 1000
  http.open "GET", "http://127.0.0.1:4777/", False
  http.send
  If Err.Number = 0 Then ServerUp = (http.status = 200)
End Function

Function AppPath(exe)
  AppPath = ""
  On Error Resume Next
  p = sh.RegRead("HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" & exe & "\")
  If Err.Number = 0 Then If fso.FileExists(p) Then AppPath = p
End Function
