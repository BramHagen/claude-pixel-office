' Start het pixelkantoor onzichtbaar op de achtergrond en open de pagina.
' Draait de server al, dan stopt de tweede meteen (poort bezet) en opent alleen de pagina.
' Optioneel argument: het pad van de pagina, bijvoorbeeld /3d/ voor de 3D-versie.
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
page = "/"
If WScript.Arguments.Count > 0 Then page = WScript.Arguments(0)
sh.Run """C:\Program Files\nodejs\node.exe"" """ & dir & "\server.mjs""", 0, False
WScript.Sleep 1000
sh.Run "http://localhost:4777" & page
