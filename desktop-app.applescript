-- Artifacts Yöneticisi — Tek butonla GitHub Pages artifact kilitle / kilidi aç / yeni yayınla
property envPrefix : "export PATH=\"/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin\"; "
property nodeBin : "/opt/homebrew/bin/node"

on getScriptPath()
	return (POSIX path of (path to home folder)) & "artifacts/publish.mjs"
end getScriptPath

on run
	set prefill to ""
	try
		set clipText to the clipboard as text
		if clipText starts with "https://huseyinozturk.github.io/artifacts/" or clipText ends with ".html" then
			set prefill to clipText
		end if
	end try

	try
		set mainDialog to display dialog "Kilitlemek veya kilidini kaldırmak istediğin sayfanın linkini yapıştır (veya dosya adını yaz):" default answer prefill with title "Artifacts Yöneticisi" buttons {"Vazgeç", "Yeni HTML Yayınla", "Devam Et"} default button "Devam Et"
	on error
		return
	end try

	set btn to button returned of mainDialog
	if btn is "Vazgeç" then return

	if btn is "Yeni HTML Yayınla" then
		my publishNewFile()
		return
	end if

	set targetLink to text returned of mainDialog
	if targetLink is "" then
		display alert "Link boş" message "Lütfen kilitlemek veya kilidini açmak istediğin sayfanın linkini yapıştır." as warning
		return
	end if

	my toggleExisting(targetLink)
end run

on toggleExisting(targetLink)
	try
		set inspectCmd to envPrefix & nodeBin & " " & quoted form of (my getScriptPath()) & " inspect " & quoted form of targetLink
		set rawJson to do shell script inspectCmd
		set checkCmd to envPrefix & nodeBin & " -e " & quoted form of "const d=JSON.parse(process.argv[1]); console.log([d.exists?'1':'0', d.locked?'1':'0', d.file||'', d.url||'', d.error||''].join('\\t'));" & " " & quoted form of rawJson
		set parsedLine to do shell script checkCmd
	on error errMsg
		display alert "Kontrol başarısız" message errMsg as critical
		return
	end try

	set oldDelim to AppleScript's text item delimiters
	set AppleScript's text item delimiters to tab
	set parts to text items of parsedLine
	set AppleScript's text item delimiters to oldDelim

	set doesExist to item 1 of parts
	set isLocked to item 2 of parts
	set fileName to item 3 of parts
	set pageUrl to item 4 of parts

	if doesExist is not "1" then
		display alert "Sayfa bulunamadı" message ("Yayınlanmış artifact bulunamadı: " & targetLink & return & return & "Yeni bir yerel HTML dosyası yayınlamak için \"Yeni HTML Yayınla\" düğmesini kullanabilirsin.") as warning
		return
	end if

	if isLocked is "0" then
		-- Currently PUBLIC -> LOCK
		try
			set pwDialog to display dialog (fileName & " şu an PUBLIC." & return & return & "Kilitlemek için yeni parola gir (en az 4 karakter):") default answer "" with hidden answer with title "Sayfayı Kilitle" buttons {"Vazgeç", "Liste Dışı + Kilitle", "Kilitle"} default button "Kilitle"
		on error
			return
		end try
		set pwBtn to button returned of pwDialog
		if pwBtn is "Vazgeç" then return
		set pw to text returned of pwDialog
		if (count of pw) < 4 then
			display alert "Parola çok kısa" message "Parola en az 4 karakter olmalıdır." as warning
			return
		end if
		set extraFlag to ""
		if pwBtn is "Liste Dışı + Kilitle" then set extraFlag to " --unlisted"

		try
			set runCmd to envPrefix & "printf '%s' " & quoted form of pw & " | " & nodeBin & " " & quoted form of (my getScriptPath()) & " lock " & quoted form of targetLink & " --password-stdin" & extraFlag
			set finalUrl to do shell script runCmd
			set the clipboard to finalUrl
			set doneDialog to display dialog ("Kilitlendi ve GitHub Pages'e gönderildi (~30 sn içinde güncellenir)." & return & return & finalUrl & return & "(Link panoya kopyalandı)") with title "Artifacts Yöneticisi" buttons {"Tamam", "Tarayıcıda Aç"} default button "Tamam"
			if button returned of doneDialog is "Tarayıcıda Aç" then open location finalUrl
		on error errMsg
			display alert "Kilitleme başarısız" message errMsg as critical
		end try
	else
		-- Currently LOCKED -> UNLOCK
		try
			set pwDialog to display dialog (fileName & " şu an ŞİFRELİ." & return & return & "Kilidi kaldırıp PUBLIC yapmak için mevcut parolayı gir:") default answer "" with hidden answer with title "Kilidi Kaldır" buttons {"Vazgeç", "Kilidi Kaldır (Public)"} default button "Kilidi Kaldır (Public)"
		on error
			return
		end try
		if button returned of pwDialog is "Vazgeç" then return
		set pw to text returned of pwDialog

		try
			set runCmd to envPrefix & "printf '%s' " & quoted form of pw & " | " & nodeBin & " " & quoted form of (my getScriptPath()) & " unlock " & quoted form of targetLink & " --password-stdin"
			set finalUrl to do shell script runCmd
			set the clipboard to finalUrl
			set doneDialog to display dialog ("Kilit kaldırıldı, sayfa artık PUBLIC (~30 sn içinde güncellenir)." & return & return & finalUrl & return & "(Link panoya kopyalandı)") with title "Artifacts Yöneticisi" buttons {"Tamam", "Tarayıcıda Aç"} default button "Tamam"
			if button returned of doneDialog is "Tarayıcıda Aç" then open location finalUrl
		on error errMsg
			display alert "Kilit açılamadı" message errMsg as critical
		end try
	end if
end toggleExisting

on publishNewFile()
	try
		set pickedFile to choose file with prompt "Yayınlamak istediğin HTML dosyasını seç:" of type {"public.html", "html"}
	on error
		return
	end try
	set posixFile to POSIX path of pickedFile

	try
		set modeDialog to display dialog ("Bu dosya nasıl yayınlansın?" & return & posixFile) with title "Yeni HTML Yayınla" buttons {"Vazgeç", "Parola ile Kilitle", "Public Yayınla"} default button "Public Yayınla"
	on error
		return
	end try
	set modeBtn to button returned of modeDialog
	if modeBtn is "Vazgeç" then return

	if modeBtn is "Public Yayınla" then
		try
			set runCmd to envPrefix & nodeBin & " " & quoted form of (my getScriptPath()) & " " & quoted form of posixFile
			set finalUrl to do shell script runCmd
			set the clipboard to finalUrl
			set doneDialog to display dialog ("Public olarak yayınlandı (~30 sn içinde canlı olur)." & return & return & finalUrl & return & "(Link panoya kopyalandı)") with title "Artifacts Yöneticisi" buttons {"Tamam", "Tarayıcıda Aç"} default button "Tamam"
			if button returned of doneDialog is "Tarayıcıda Aç" then open location finalUrl
		on error errMsg
			display alert "Yayınlama başarısız" message errMsg as critical
		end try
	else
		try
			set pwDialog to display dialog "Yeni parola gir (en az 4 karakter):" default answer "" with hidden answer with title "Şifreli Yayınla" buttons {"Vazgeç", "Liste Dışı + Kilitle", "Kilitle ve Yayınla"} default button "Kilitle ve Yayınla"
		on error
			return
		end try
		set pwBtn to button returned of pwDialog
		if pwBtn is "Vazgeç" then return
		set pw to text returned of pwDialog
		if (count of pw) < 4 then
			display alert "Parola çok kısa" message "Parola en az 4 karakter olmalıdır." as warning
			return
		end if
		set extraFlag to ""
		if pwBtn is "Liste Dışı + Kilitle" then set extraFlag to " --unlisted"

		try
			set runCmd to envPrefix & "printf '%s' " & quoted form of pw & " | " & nodeBin & " " & quoted form of (my getScriptPath()) & " " & quoted form of posixFile & " --lock --password-stdin" & extraFlag
			set finalUrl to do shell script runCmd
			set the clipboard to finalUrl
			set doneDialog to display dialog ("Şifrelendi ve GitHub Pages'e gönderildi (~30 sn içinde canlı olur)." & return & return & finalUrl & return & "(Link panoya kopyalandı)") with title "Artifacts Yöneticisi" buttons {"Tamam", "Tarayıcıda Aç"} default button "Tamam"
			if button returned of doneDialog is "Tarayıcıda Aç" then open location finalUrl
		on error errMsg
			display alert "Şifreli yayınlama başarısız" message errMsg as critical
		end try
	end if
end publishNewFile
