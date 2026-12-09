-- Artifacts Yöneticisi — Tüm dökümanları (liste dışı dahil) listele, link kopyala, kilitle, kilidi aç, yeni HTML yayınla
property envPrefix : "export PATH=\"/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin\"; "
property nodeBin : "/opt/homebrew/bin/node"

on getScriptPath()
	return (POSIX path of (path to home folder)) & "artifacts/publish.mjs"
end getScriptPath

on run
	try
		set listCmd to envPrefix & nodeBin & " " & quoted form of (my getScriptPath()) & " list --json"
		set rawJson to do shell script listCmd
		set fmtCmd to envPrefix & nodeBin & " -e " & quoted form of "const items = JSON.parse(process.argv[1]); for (const x of items) { const tag = x.locked ? (x.listed ? '[ŞİFRELİ]' : '[ŞİFRELİ · LİSTE DIŞI]') : (x.listed ? '[PUBLIC]' : '[PUBLIC · LİSTE DIŞI]'); console.log(`${tag} ${x.file} — ${x.title}`); }" & " " & quoted form of rawJson
		set formattedLines to do shell script fmtCmd
	on error errMsg
		display alert "Liste okunamadı" message errMsg as critical
		return
	end try

	set menuItems to {}
	if formattedLines is not "" then
		set oldDelim to AppleScript's text item delimiters
		set AppleScript's text item delimiters to return
		set docRows to text items of formattedLines
		set AppleScript's text item delimiters to oldDelim
		repeat with r in docRows
			if (r as text) is not "" then set end of menuItems to (r as text)
		end repeat
	end if

	set end of menuItems to "────────────────────────"
	set end of menuItems to "+ Yeni HTML Yayınla..."
	set end of menuItems to "Link Yapıştırarak İşlem Yap..."

	set chosen to choose from list menuItems with title "Artifacts Yöneticisi" with prompt "Döküman seç (liste dışı olanlar dahil hepsi burada):" OK button name "Seç" cancel button name "Kapat"
	if chosen is false then return
	set picked to item 1 of chosen

	if picked is "────────────────────────" then return
	if picked is "+ Yeni HTML Yayınla..." then
		my publishNewFile()
		return
	end if
	if picked is "Link Yapıştırarak İşlem Yap..." then
		my promptAndManageLink()
		return
	end if

	-- Extract filename from "[TAG] <file.html> — <title>"
	set extractCmd to envPrefix & nodeBin & " -e " & quoted form of "const s = process.argv[1]; const m = /\\]\\s+([^\\s]+\\.html)\\b/.exec(s); console.log(m ? m[1] : '');" & " " & quoted form of picked
	set fileName to do shell script extractCmd
	if fileName is "" then return
	my manageDocument(fileName)
end run

on promptAndManageLink()
	set prefill to ""
	try
		set clipText to the clipboard as text
		if clipText starts with "https://huseyinozturk.github.io/artifacts/" or clipText ends with ".html" then
			set prefill to clipText
		end if
	end try

	try
		set linkDialog to display dialog "Linki yapıştır (veya dosya adını yaz):" default answer prefill with title "Link ile İşlem" buttons {"Vazgeç", "Devam Et"} default button "Devam Et"
	on error
		return
	end try
	if button returned of linkDialog is "Vazgeç" then return
	set targetLink to text returned of linkDialog
	if targetLink is "" then return
	my manageDocument(targetLink)
end promptAndManageLink

on manageDocument(targetLink)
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
		display alert "Sayfa bulunamadı" message ("Yayınlanmış artifact bulunamadı: " & targetLink) as warning
		return
	end if

	if isLocked is "0" then
		try
			set actDialog to display dialog (fileName & " — Durum: PUBLIC" & return & return & pageUrl) with title "Döküman İşlemi" buttons {"Linki Kopyala / Aç", "Kilitle", "Vazgeç"} default button "Linki Kopyala / Aç"
		on error
			return
		end try
		set actBtn to button returned of actDialog
		if actBtn is "Vazgeç" then return
		if actBtn is "Linki Kopyala / Aç" then
			set the clipboard to pageUrl
			set openD to display dialog ("Link panoya kopyalandı:" & return & return & pageUrl) with title "Artifacts Yöneticisi" buttons {"Tamam", "Tarayıcıda Aç"} default button "Tarayıcıda Aç"
			if button returned of openD is "Tarayıcıda Aç" then open location pageUrl
			return
		end if

		-- Lock flow
		try
			set pwDialog to display dialog (fileName & " için yeni parola gir (en az 4 karakter):") default answer "" with hidden answer with title "Sayfayı Kilitle" buttons {"Vazgeç", "Liste Dışı + Kilitle", "Kilitle"} default button "Kilitle"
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
			set runCmd to envPrefix & "printf '%s' " & quoted form of pw & " | " & nodeBin & " " & quoted form of (my getScriptPath()) & " lock " & quoted form of fileName & " --password-stdin" & extraFlag
			set finalUrl to do shell script runCmd
			set the clipboard to finalUrl
			set doneDialog to display dialog ("Kilitlendi ve GitHub Pages'e gönderildi (~30 sn içinde güncellenir)." & return & return & finalUrl & return & "(Link panoya kopyalandı)") with title "Artifacts Yöneticisi" buttons {"Tamam", "Tarayıcıda Aç"} default button "Tamam"
			if button returned of doneDialog is "Tarayıcıda Aç" then open location finalUrl
		on error errMsg
			display alert "Kilitleme başarısız" message errMsg as critical
		end try
	else
		try
			set actDialog to display dialog (fileName & " — Durum: ŞİFRELİ" & return & return & pageUrl) with title "Döküman İşlemi" buttons {"Linki Kopyala / Aç", "Kilidi Kaldır (Public)", "Vazgeç"} default button "Linki Kopyala / Aç"
		on error
			return
		end try
		set actBtn to button returned of actDialog
		if actBtn is "Vazgeç" then return
		if actBtn is "Linki Kopyala / Aç" then
			set the clipboard to pageUrl
			set openD to display dialog ("Link panoya kopyalandı:" & return & return & pageUrl) with title "Artifacts Yöneticisi" buttons {"Tamam", "Tarayıcıda Aç"} default button "Tarayıcıda Aç"
			if button returned of openD is "Tarayıcıda Aç" then open location pageUrl
			return
		end if

		-- Unlock flow
		try
			set pwDialog to display dialog (fileName & " kilidini kaldırıp PUBLIC yapmak için mevcut parolayı gir:") default answer "" with hidden answer with title "Kilidi Kaldır" buttons {"Vazgeç", "Kilidi Kaldır (Public)"} default button "Kilidi Kaldır (Public)"
		on error
			return
		end try
		if button returned of pwDialog is "Vazgeç" then return
		set pw to text returned of pwDialog

		try
			set runCmd to envPrefix & "printf '%s' " & quoted form of pw & " | " & nodeBin & " " & quoted form of (my getScriptPath()) & " unlock " & quoted form of fileName & " --password-stdin"
			set finalUrl to do shell script runCmd
			set the clipboard to finalUrl
			set doneDialog to display dialog ("Kilit kaldırıldı, sayfa artık PUBLIC (~30 sn içinde güncellenir)." & return & return & finalUrl & return & "(Link panoya kopyalandı)") with title "Artifacts Yöneticisi" buttons {"Tamam", "Tarayıcıda Aç"} default button "Tamam"
			if button returned of doneDialog is "Tarayıcıda Aç" then open location finalUrl
		on error errMsg
			display alert "Kilit açılamadı" message errMsg as critical
		end try
	end if
end manageDocument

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
