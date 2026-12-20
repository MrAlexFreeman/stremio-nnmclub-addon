' Скрытый запуск аддона NNM+RuTracker (для автозагрузки и ярлыка).
' Аддон слушает только 127.0.0.1:7331, наружу ничего не отдаёт.
Set shell = CreateObject("WScript.Shell")
base = Left(WScript.ScriptFullName, InStrRev(WScript.ScriptFullName, "\"))
shell.Run """" & base & "addon.cmd""", 0, False
