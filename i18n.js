/* Language of the interface. The program is written in English; this file turns every shown text into Slovenian.
   t(text) translates a finished English text, tf(pattern, ...values) fills {0}, {1} first,
   setText(element, text) also remembers the English text, so a change of language reaches the element. */
(() => {
    // {0}, {1} ... keep their content; {e} is itself translated (usually an error message).
    const SLOVENIAN = {
        // title bar and main page
        'Search songs': 'Iskanje pesmi',
        'Download music': 'Prenos glasbe',
        'Create permutation': 'Nova permutacija',
        'Settings': 'Nastavitve',
        'Download Music': 'Prenesi glasbo',
        'Create Permutation': 'Ustvari permutacijo',
        'Change Music Dir': 'Zamenjaj mapo z glasbo',
        'Import Classifications': 'Uvozi klasifikacije',
        'Export Classifications': 'Izvozi klasifikacije',
        'No song selected': 'Ni izbrane pesmi',
        'Previous': 'Prejšnja',
        'Play / Pause': 'Predvajaj / premor',
        'Next': 'Naslednja',
        'Open in system player': 'Odpri v sistemskem predvajalniku',
        'Open on YouTube': 'Odpri na YouTubu',
        'System player': 'Sistemski predvajalnik',
        'Auto Next': 'Samodejno naprej',
        'Normalize': 'Izenači glasnost',
        'Classifications': 'Klasifikacije',
        '(press {0} to confirm)': '({0} za potrditev)',
        'Classified': 'Klasificirano',
        'Center Current Song': 'Pokaži trenutno pesem',
        'Other': 'Drugo',
        'Enter custom value...': 'Vpiši svojo vrednost ...',
        'Unclassified': 'Neklasificirano',
        'Name': 'Ime',
        'Category': 'Kategorija',
        'Tier': 'Razred',
        'Happiness': 'Veselost',
        'Happyness': 'Veselost',
        'Version': 'Različica',
        'Playlists': 'Playliste',
        'Channel': 'Kanal',
        'Uploaded': 'Objavljeno',

        // settings
        'Close': 'Zapri',
        'Minimize': 'Pomanjšaj',
        'Maximize': 'Povečaj',
        'Restore': 'Obnovi',
        'Show Prev / Play / Next below the timeline': 'Pod časovnico pokaži gumbe Nazaj / Predvajaj / Naprej',
        'Show the buttons with text in a frame at the top instead of in the title bar': 'Gumbe z besedilom pokaži v okvirčku na vrhu namesto v naslovni letvi',
        'Show the progress row and a frame around the classification columns': 'Pokaži vrstico z napredkom in okvir okoli stolpcev s klasifikacijami',
        'Checked when the program starts:': 'Obkljukano ob zagonu programa:',
        'Always show the custom value fields, not only when Other is chosen': 'Polja za svojo vrednost pokaži vedno, ne samo ob izbiri »Drugo«',
        'Miniplayer': 'Miniplayer',
        'Fit the window to the columns': 'Prilagodi širino okna stolpcem',
        'Fit the height to the longest column': 'Prilagodi višino okna najdaljšemu stolpcu',
        'Blue background of the buttons in the title bar': 'Modro ozadje gumbov v naslovni letvi',
        'Dark inside of the classification columns': 'Temna notranjost stolpcev s klasifikacijami',
        'Fit the width of each classification column to its content': 'Širino vsakega stolpca prilagodi vsebini',
        'Window color': 'Barva okna',
        'Color of the boxes': 'Barva okvirčkov',
        'Picture in the miniplayer': 'Slika v miniplayerju',
        'Pictures on the main page': 'Slike na osnovni strani',
        'Pictures in the search table': 'Slike v tabeli iskalnega okna',
        'Square': 'Kvadratno',
        'AI for smart permutations': 'AI za pametne permutacije',
        'First one that is signed in': 'Prvi, ki je prijavljen',
        'Put the whole song table into the copied AI prompt, not only the path of its file': 'V kopirani prompt za AI vstavi celo tabelo pesmi namesto poti do datoteke',
        'Underline misspelled words in the AI prompt': 'V promptu za AI podčrtaj napačno napisane besede',
        'Position': 'Položaj',
        'Click a shortcut and press a new combination. Esc cancels, Delete removes it. Changes save automatically.': 'Klikni bližnjico in pritisni novo kombinacijo. Esc prekliče spremembo, Delete odstrani bližnjico. Nastavitve se shranijo samodejno.',
        'Media keys on the keyboard always work too.': 'Predvajalne tipke na tipkovnici delujejo vedno.',
        'Action': 'Dejanje',
        'Shortcut': 'Bližnjica',
        'Press a shortcut...': 'Pritisni kombinacijo ...',
        'This shortcut is already used for: {e}': 'To bližnjico že uporablja: {e}',
        'Confirm classification': 'Potrdi klasifikacijo',
        'Back 5 seconds': '5 sekund nazaj',
        'Forward 5 seconds': '5 sekund naprej',
        'Previous song': 'Prejšnja pesem',
        'Next song': 'Naslednja pesem',
        'Space': 'Preslednica',

        // permutation, playlist and song selection
        'Create New Permutation': 'Nova permutacija',
        'Check all options you want to include in your song permutation': 'Označi vse možnosti, ki naj bodo v permutaciji',
        'Select Playlists (Optional)': 'Izberi playliste (neobvezno)',
        'Select Songs (Optional)': 'Izberi pesmi (neobvezno)',
        'None selected': 'Nič izbrano',
        'All selected': 'Vse izbrane',
        '{0} playlists selected': 'Izbranih playlist: {0}',
        '{0} songs selected': 'Izbranih pesmi: {0}',
        'Min Duration (min or mm:ss):': 'Trajanje (min ali mm:ss):',
        'to': 'do',
        'Min': 'Od',
        'Max': 'Do',
        'Import Config': 'Uvozi nastavitve',
        'Import Config ▾': 'Uvozi nastavitve ▾',
        'Choose another file...': 'Izberi drugo datoteko ...',
        'Copy into the program\'s folder?': 'Kopiram v mapo programa?',
        'The copied files will be in the import menu. There are more in the same folder; check the ones you want.': 'Kopirane datoteke bodo v meniju za uvoz. V isti mapi jih je več, zato označi tiste, ki jih želiš.',
        'Copy this file into the program\'s folder? It will then be in this menu.': 'Kopiram datoteko v mapo programa? Potem bo tudi v tem meniju.',
        'Copy': 'Kopiraj',
        'Don\'t copy': 'Ne kopiraj',
        'Could not copy the file: {e}': 'Datoteke ni bilo mogoče kopirati: {e}',
        'Smart permutation': 'Pametna permutacija',
        'Describe which songs you want, for example: S++ songs or anything by Sabaton, but nothing live.': 'Opiši, katere pesmi želiš, na primer: S++ ali karkoli od Sabaton, ampak nič v živo',
        'Script that chooses the songs. The AI writes it; you can also paste or change it.': 'Skripta, ki izbere pesmi. Napiše jo AI, lahko pa jo tudi prilepiš ali popraviš.',
        'Add the manual choice to the prompt': 'V prompt dodaj ročno izbiro',
        'In the description you can then refer to what is checked above, for example: my choice or anything by Sabaton': 'V opisu se lahko potem skličeš na to, kar je izbrano zgoraj, na primer: moja ročna izbira ali karkoli od Sabaton',
        'Random order': 'Naključni vrstni red',
        'Choose a sorting. General ones, for all permutations, are blue.': 'Izberi sortiranje. Splošna, ki veljajo za vse permutacije, so modra.',
        'Name of the sorting': 'Ime sortiranja',
        'Make general': 'Naredi splošno',
        'Saves the sorting in its own file, so that every permutation can use it': 'Sortiranje shrani v svojo datoteko, da ga lahko uporabi vsaka permutacija',
        'Describe the order, for example: oldest first, songs of the same year by artist': 'Opiši vrstni red, na primer: najprej najstarejše, pesmi istega leta po izvajalcu',
        'Script that sorts the songs. The AI writes it; you can also paste or change it.': 'Skripta, ki razvrsti pesmi. Napiše jo AI, lahko pa jo tudi prilepiš ali popraviš.',
        'First let the AI write the script for the sorting or paste one.': 'Najprej naj AI napiše skripto za sortiranje ali pa jo prilepi.',
        '{0} songs sorted, first: {1}': 'Razvrščenih pesmi: {0}, prva: {1}',
        '{0}: {1} songs sorted, first: {2}': '{0}: razvrščenih pesmi: {1}, prva: {2}',
        'Sorting {0}': 'Sortiranje {0}',
        'New sorting': 'Novo sortiranje',
        'The sorting could not be saved: {e}': 'Sortiranja ni bilo mogoče shraniti: {e}',
        'This file is not in the folder of the sortings.': 'Ta datoteka ni v mapi s sortiranji.',
        'This file does not belong to the program.': 'Ta datoteka ne spada k programu.',
        'Remove...': 'Odstrani ...',
        'Remove': 'Odstrani',
        'Remove "{0}"?': 'Odstranim »{0}«?',
        'Show in the menu again': 'Spet pokaži v meniju',
        'Show hidden ({0})': 'Pokaži skrite ({0})',
        'Hide hidden': 'Skrij skrite',
        'Do not show it in the menu': 'Ne prikazuj v meniju',
        'Delete the file (it goes to the Recycle Bin)': 'Izbriši datoteko (premakne se v koš)',
        'Delete the general sorting (its file goes to the Recycle Bin)': 'Izbriši splošno sortiranje (datoteka se premakne v koš)',
        'Delete it from the permutation "{0}"': 'Izbriši iz permutacije »{0}«',
        'Delete it from this permutation': 'Izbriši iz te permutacije',
        'Could not delete the file: {e}': 'Datoteke ni bilo mogoče izbrisati: {e}',
        'Generate code': 'Ustvari kodo',
        'An AI on this computer writes the script': 'Skripto napiše AI na tem računalniku',
        'Copy prompt for an AI': 'Kopiraj prompt za AI',
        'Copies a prompt with everything an AI needs to know': 'Kopira prompt z vsem, kar mora AI vedeti',
        'Copied ({0} kB). Give it to an AI and paste its answer into the script field.': 'Kopirano ({0} kB). Daj ga AI-ju, odgovor pa prilepi v okvirček za skripto.',
        'The AI is writing the script...': 'AI piše skripto ...',
        '{0} of {1} songs match.': 'Ustreza {0} od {1} pesmi.',
        '{0}: {1} of {2} songs match.': '{0}: ustreza {1} od {2} pesmi.',
        'The script does not work: {e}': 'Skripta ne deluje: {e}',
        'The script did not finish in time.': 'Skripta se ni končala pravočasno.',
        'The script could not be started.': 'Skripte ni bilo mogoče zagnati.',
        'The script was written for an earlier description.': 'Skripta je napisana za prejšnji opis.',
        'First let the AI write the script or paste one.': 'Najprej naj AI napiše skripto ali pa jo prilepi.',
        'No AI program was found on this computer.': 'Na tem računalniku ni programa Claude Code, Codex ali Antigravity CLI.',
        '{0} was not found on this computer.': 'Programa {0} na tem računalniku ni.',
        '{0} is not signed in.': '{0} ni prijavljen.',
        'The AI took too long to answer.': 'AI ni odgovoril pravočasno.',
        'Sign in': 'Prijava',
        'Sign in? The sign-in page opens in your browser.': 'Se prijaviš? Stran za prijavo se odpre v brskalniku.',
        'Waiting for the sign-in in the browser...': 'Čakam na prijavo v brskalniku ...',
        'The sign-in did not finish.': 'Prijava se ni dokončala.',
        'Export Config': 'Izvozi nastavitve',
        'Select Playlists': 'Izberi playliste',
        'Select Songs': 'Izberi pesmi',
        'Select All': 'Izberi vse',
        'Select all': 'Izberi vse',
        'Other (everything else)': 'Drugo (vse ostalo)',
        'Search playlists...': 'Išči playliste ...',
        'Search songs...': 'Išči pesmi ...',
        'Sort by:': 'Razvrsti:',
        'Count': 'Število',
        'Duration': 'Trajanje',
        'Confirm': 'Potrdi',
        'On No Playlist': 'Na nobeni playlisti',
        'Not From YouTube': 'Ni z YouTuba',
        '{0} songs': '{0} pesmi',
        '1 song': '1 pesem',
        '{0} videos': '{0} videov',

        // first start and library scan
        'Welcome to Music Downloader + Player + Clasifyer': 'Dobrodošel v Music Downloader + Player + Clasifyer',
        'Have a Config.json?': 'Imaš Config.json?',
        'Load Default Config': 'Naloži privzete nastavitve',
        'Load Other Config': 'Naloži druge nastavitve',
        'Or set up manually:': 'Ali nastavi ročno:',
        'Music Directory:': 'Mapa z glasbo:',
        'Select your music folder...': 'Izberi mapo z glasbo ...',
        'Browse': 'Prebrskaj',
        'Classification CSV (Optional):': 'CSV s klasifikacijami (neobvezno):',
        'Import existing classifications...': 'Uvozi obstoječe klasifikacije ...',
        'Import': 'Uvozi',
        'Update': 'Posodobi',
        'Select newer CSV file': 'Izberi novejšo datoteko CSV',
        'Permutation Config (Optional):': 'Nastavitve permutacije (neobvezno):',
        'Import permutation filter...': 'Uvozi filter permutacije ...',
        'Start': 'Začni',
        'Save Config & Start': 'Shrani nastavitve in začni',
        'Analyzing Music Library': 'Pregled glasbene knjižnice',
        'Scanning for durations and volume peaks. This only happens once for new songs.': 'Merim trajanje in največjo glasnost. Za nove pesmi se to zgodi samo enkrat.',
        'Overall Progress:': 'Napredek:',
        'Initializing...': 'Pripravljam ...',
        'Analyzing: {0}': 'Pregledujem: {0}',

        // download window
        'Download Music from YouTube': 'Prenos glasbe z YouTuba',
        'Change Takeout Playlists Dir': 'Zamenjaj mapo s playlistami Takeout',
        'Songs I Deleted': 'Pesmi, ki sem jih izbrisal',
        'Songs I Deleted: These files were previously downloaded but have been deleted from disk. Select files to restore (re-download) them.': 'Pesmi, ki sem jih izbrisal: Te datoteke so bile že prenesene, a so izbrisane z diska. Izberi tiste, ki jih želiš znova prenesti.',
        'Unavailable Songs': 'Nedosegljive pesmi',
        'Unavailable Songs: Videos marked as unavailable will be skipped by standard downloads. You can retry downloading them or ignore them to hide them from this list.': 'Nedosegljive pesmi: Običajni prenos preskoči videe, označene kot nedosegljive. Lahko jih poskusiš znova prenesti ali pa jih skriješ s tega seznama.',
        '# of videos': 'Število videov',
        'Unchecked first, then name': 'Najprej neoznačene, nato ime',
        'Unchecked first, then # of videos': 'Najprej neoznačene, nato število videov',
        'Load playlists by selecting a Takeout folder above': 'Za prikaz playlist zgoraj izberi mapo Takeout',
        'Start Download': 'Začni prenos',
        'Stop after current attempt': 'Ustavi po trenutnem poskusu',
        'Finish the current attempt, then stop': 'Dokončaj trenutni poskus, nato ustavi',
        'Update Playlists Data': 'Posodobi podatke o playlistah',
        'Update playlists with an API key (public playlists only)': 'Posodobi playliste s ključem API (samo javne)',
        'Cancel Google sign-in / import': 'Prekliči prijavo v Google / uvoz',
        'Max Downloads:': 'Največ prenosov:',
        'Delay [s]:': 'Premor [s]:',
        'Ready - Select a Takeout folder and load playlists': 'Pripravljeno – izberi mapo Takeout in naloži playliste',
        'Loading playlists...': 'Nalagam playliste ...',
        'Loaded {0} playlists ({1} pre-selected). Ready.': 'Naloženih playlist: {0} (izbranih: {1}). Pripravljeno.',
        'Loaded {0} playlists ({1} pre-selected). Updated ({2} written, {3} kept).': 'Naloženih playlist: {0} (izbranih: {1}). Posodobljeno (zapisanih: {2}, ohranjenih: {3}).',
        'Previous playlists backed up to: {0}': 'Varnostna kopija prejšnjih playlist: {0}',
        'Starting download...': 'Začenjam prenos ...',
        'Analyzing downloaded songs...': 'Pregledujem prenesene pesmi ...',
        'Fetching info...': 'Pridobivam podatke ...',
        'Stopped.': 'Ustavljeno.',
        'Complete!': 'Končano!',
        'Success: {0}, Failed: {1}, Skipped: {2}': 'Uspešno: {0}, neuspešno: {1}, preskočeno: {2}',
        'Success': 'Uspešno',
        'Failed': 'Neuspešno',
        'Error: {e}': 'Napaka: {e}',
        'Downloads saved, but library analysis failed: {e}': 'Prenosi so shranjeni, pregled knjižnice pa ni uspel: {e}',
        'A download is already running.': 'Prenos že poteka.',
        'Working...': 'Delam ...',
        'Downloading': 'Prenašam',
        'Syncing': 'Usklajujem',
        'Loaded {0} playlists': 'Naloženih playlist: {0}',
        'Syncing local files with tracking data...': 'Usklajujem datoteke na disku s seznami ...',
        'Sync complete. Registered {0} manual files, updated tracking.': 'Usklajeno. Na novo zabeleženih datotek: {0}.',
        'Local files are in sync.': 'Datoteke na disku so usklajene.',
        'Finished: Playlist data generated': 'Končano: podatki o playlistah so pripravljeni',
        'Checking for manually deleted files...': 'Preverjam ročno izbrisane datoteke ...',
        'Checking existing files...': 'Preverjam obstoječe datoteke ...',
        'Need to download {0} songs ({1} exist/skipped)': 'Za prenos: {0} (že prenesenih ali preskočenih: {1})',
        'All songs already downloaded or skipped ({0} total).': 'Vse pesmi so že prenesene ali preskočene (skupaj: {0}).',
        'Stopping: Session limit of {0} downloads reached.': 'Ustavljam: dosežena je omejitev prenosov ({0}).',
        'Retrying ({0}/3): {1}': 'Poskušam znova ({0}/3): {1}',
        'Progress: {0}/{1} (Success: {2}, Failed: {3})': 'Napredek: {0}/{1} (uspešno: {2}, neuspešno: {3})',
        'Waiting for YouTube cookies...': 'Čakam na piškotke za YouTube ...',

        // unavailable and deleted songs
        'Unavailable Videos': 'Nedosegljivi videi',
        'Newest First': 'Najprej najnovejši',
        'Oldest First': 'Najprej najstarejši',
        'Video ID': 'ID videa',
        'Retry Selected': 'Znova prenesi izbrane',
        'Ignore Selected': 'Skrij izbrane',
        'Restore Selected': 'Obnovi izbrane',
        'No unavailable videos tracking.': 'Ni nedosegljivih videov.',
        'No manually deleted videos tracking.': 'Ni ročno izbrisanih videov.',
        'Checking file status...': 'Preverjam datoteke ...',
        'Open in containing playlists': 'Odpri v playlistah, na katerih je',
        'Open in Wayback Machine': 'Odpri v Wayback Machine',
        'Status: {e}': 'Stanje: {e}',
        'red': 'rdeče',
        'orange': 'oranžno',
        'yellow': 'rumeno',
        'Render Error: {e}': 'Napaka pri prikazu: {e}',
        'Error loading list: {e}': 'Seznama ni bilo mogoče naložiti: {e}',

        // cookies
        'Cookie Assistant (Age Restriction)': 'Pomočnik za piškotke (starostna omejitev)',
        'One or more videos are **age-restricted**. To download them, you need to provide a `cookies.txt` file from your browser where you are logged into YouTube.': 'Vsaj en video ima **starostno omejitev**. Za prenos potrebuješ datoteko `cookies.txt` iz brskalnika, v katerem si prijavljen v YouTube.',
        'How to get cookies:': 'Kako do piškotkov:',
        'Install': 'Namesti razširitev',
        'extension (': '(',
        'Open YouTube and click the extension icon.': 'Odpri YouTube in klikni ikono razširitve.',
        'Click': 'Klikni',
        '(Netscape format).': '(oblika Netscape).',
        'Step 2: Upload the exported file': '2. korak: naloži izvoženo datoteko',
        'Select cookies.txt': 'Izberi cookies.txt',
        'cookies.txt uploaded and ready!': 'cookies.txt je naložen in pripravljen!',
        'Upload failed': 'Nalaganje ni uspelo',

        // playlist import
        'Import playlists': 'Uvoz playlist',
        'Change YouTube profile': 'Zamenjaj profil YouTube',
        'Change API key': 'Zamenjaj ključ API',
        'Sign in with Google': 'Prijava z Googlom',
        'Change Google account': 'Zamenjaj račun Google',
        'Import public, unlisted and private playlists': 'Uvozi javne, skrite in zasebne playliste',
        'Sign in with a different OAuth client…': 'Prijava z drugim odjemalcem OAuth …',
        'Replace the active playlists and keep a backup': 'Zamenjaj trenutne playliste in ohrani varnostno kopijo',
        'Only add files that are not there yet': 'Dodaj samo datoteke, ki jih še ni',
        'Add missing files and replace existing ones with the new versions': 'Dodaj manjkajoče datoteke in obstoječe zamenjaj z novimi',
        'The main playlist list file is updated so that it names exactly the playlists whose files are present afterwards.': 'Glavni seznam se posodobi tako, da vsebuje natanko tiste playliste, katerih datoteke so na koncu prisotne.',
        'Cancel': 'Prekliči',
        'Import Takeout Playlists': 'Uvoz playlist iz Takeouta',
        'Found {0} playlist CSV files in "{1}". How would you like to update the program\'s playlist folder?': 'Najdenih datotek CSV s playlistami: {0}, v mapi »{1}«. Kako naj posodobim mapo s playlistami v programu?',
        'Import playlists with Google sign-in': 'Uvoz playlist s prijavo v Google',
        'Choose how to import public, unlisted and private playlists from your signed-in YouTube account.': 'Izberi način uvoza javnih, skritih in zasebnih playlist iz prijavljenega računa YouTube.',
        'Update Playlists Data (YouTube API)': 'Posodobitev podatkov o playlistah (YouTube API)',
        'Public playlists only. Add and Overwrite keep local playlists missing from this result. Replace removes them from the active set but keeps a backup.': 'Samo javne playliste. Možnosti b) in c) ohranita lokalne playliste, ki jih v tem rezultatu ni. Možnost a) jih odstrani iz trenutnih, a ohrani varnostno kopijo.',
        'YouTube profile: {e} | API key: {e}': 'Profil YouTube: {e} | Ključ API: {e}',
        '(not set)': '(ni nastavljeno)',
        'configured': 'nastavljen',
        'Opening Google sign-in…': 'Odpiram prijavo v Google …',
        'Signed in. Choose how to import playlists.': 'Prijava je uspela. Izberi način uvoza playlist.',
        'Google sign-in canceled. No playlists were changed.': 'Prijava v Google je preklicana. Playliste niso spremenjene.',
        'Google sign-in did not finish.': 'Prijava v Google se ni dokončala.',
        'Google sign-in failed': 'Prijava v Google ni uspela',
        'Connecting to your Google account...': 'Povezujem se z računom Google ...',
        'Connecting to YouTube API...': 'Povezujem se z YouTube API ...',
        'Looking up channel...': 'Iščem kanal ...',
        'Google playlist import in progress...': 'Uvažam playliste iz računa Google ...',
        'Processing YouTube API requests...': 'Berem podatke z YouTube API ...',
        '{0}/{1} playlists | {e}': 'Playliste {0}/{1} | {e}',
        'Google import canceled. Existing playlists were not changed.': 'Uvoz iz Googla je preklican. Obstoječe playliste niso spremenjene.',
        'Failed to fetch playlists from YouTube API.': 'Playlist ni bilo mogoče pridobiti z YouTube API.',
        'YouTube API Error: {e}': 'Napaka YouTube API: {e}',
        'Replace the active set with {0} playlists from “{e}”? The previous set will be backed up.': 'Zamenjam trenutne playliste z novimi iz »{e}« (število: {0})? Prejšnje se shranijo v varnostno kopijo.',
        'the signed-in YouTube channel': 'prijavljenega kanala YouTube',
        'Replace playlists?': 'Zamenjam playliste?',
        'Replace': 'Zamenjaj',
        'Playlist replacement canceled. Existing playlists were not changed.': 'Zamenjava playlist je preklicana. Obstoječe playliste niso spremenjene.',
        'This YouTube channel has no importable playlists. Existing playlists were not changed.': 'Ta kanal YouTube nima playlist za uvoz. Obstoječe playliste niso spremenjene.',
        'Saving playlist files...': 'Shranjujem playliste ...',
        'Updating playlist files...': 'Posodabljam playliste ...',
        'Not signed in to YouTube': 'Nisi prijavljen v YouTube',
        'Public only': 'Samo javne',
        'Sign in to include private and unlisted playlists. Without sign-in, only public playlists are fetched. If you then choose Replace, playlists missing from that result leave the active set; a backup is kept.': 'S prijavo zajameš tudi zasebne in skrite playliste, brez nje samo javne. Če nato izbereš zamenjavo, se playliste, ki jih v rezultatu ni, odstranijo iz trenutnih; varnostna kopija ostane.',

        // YouTube API key
        'YouTube API Setup': 'Nastavitev YouTube API',
        'Enter a YouTube Data API v3 key and the channel whose playlists should be loaded. Both are remembered. This method only shows': 'Vpiši ključ YouTube Data API v3 in kanal, katerega playliste želiš naložiti. Oboje se shrani. Ta način pokaže samo',
        'public': 'javne',
        'playlists. For private or unlisted playlists, sign in with Google below.': 'playliste. Za zasebne ali skrite se spodaj prijavi z Googlom.',
        'API key': 'Ključ API',
        'YouTube channel (URL, @handle or handle)': 'Kanal YouTube (URL, @ime ali ime)',
        'https://www.youtube.com/@channel, @channel or channel': 'https://www.youtube.com/@kanal, @kanal ali kanal',
        'How do I get an API key?': 'Kako dobim ključ API?',
        'Save': 'Shrani',
        'Please enter a YouTube Data API v3 key.': 'Vpiši ključ YouTube Data API v3.',
        'Please enter a YouTube channel (@handle, URL or channel ID).': 'Vpiši kanal YouTube (@ime, URL ali ID kanala).',

        // messages
        'Music Player': 'Predvajalnik glasbe',
        'Please select your music directory first.': 'Najprej izberi mapo z glasbo.',
        'Please select a music directory first.': 'Najprej izberi mapo z glasbo.',
        'Please select a Music Directory first.': 'Najprej izberi mapo z glasbo.',
        'Please set up your music directory first (in the main app).': 'Najprej nastavi mapo z glasbo (v glavnem oknu).',
        'Please click "Browse" and select your music folder.': 'Klikni »Prebrskaj« in izberi mapo z glasbo.',
        'No MP3 files found in the selected directory.': 'V izbrani mapi ni glasbenih datotek.',
        'Classifications exported successfully!': 'Klasifikacije so izvožene.',
        'CSV must have a "video_id" column': 'CSV mora imeti stolpec »video_id«.',
        'Error importing CSV: {e}': 'Uvoz CSV ni uspel: {e}',
        'Could not find file: {0}': 'Datoteke ni mogoče najti: {0}',
        "Please enter a value for {e} 'Other' field.": 'Vpiši svojo vrednost v stolpcu {e} ali izberi drugo možnost.',
        'Please select a {e}.': 'Izberi vrednost v stolpcu {e}.',
        'No classification columns defined.': 'Ni določenih stolpcev za klasifikacijo.',
        'No songs match these criteria.': 'Tem pogojem ne ustreza nobena pesem.',
        'Could not import config: {e}': 'Uvoz nastavitev ni uspel: {e}',
        'YTBackup failed to initialize: {e}': 'Priprava prenosov ni uspela: {e}',
        'Error loading playlists: {e}': 'Playlist ni bilo mogoče naložiti: {e}',
        'Error updating playlists: {e}': 'Playlist ni bilo mogoče posodobiti: {e}',
        'Please select at least one playlist.': 'Izberi vsaj eno playlisto.',
        'The selected folder does not contain valid Takeout playlist CSV files.': 'V izbrani mapi ni veljavnih datotek CSV s playlistami iz Takeouta.',
        'Could not open YouTube playlist import: {e}': 'Uvoza playlist z YouTuba ni bilo mogoče odpreti: {e}',
        'Failed to load unavailable videos: {e}': 'Nedosegljivih videov ni bilo mogoče naložiti: {e}',
        'Please select videos to ignore.': 'Izberi videe, ki jih želiš skriti.',
        'Please select videos to retry.': 'Izberi videe, ki jih želiš znova prenesti.',
        'Please select files to restore.': 'Izberi datoteke, ki jih želiš obnoviti.',
        'Video not found in any currently loaded local playlist backup.': 'Tega videa ni na nobeni naloženi playlisti.',
        '{0} could not be written. Is it open in another program?': 'Datoteke {0} ni mogoče zapisati. Je odprta v drugem programu?',
        '{0} could not be written: {e}': 'Datoteke {0} ni mogoče zapisati: {e}',
        '{0} could not be read: {e}': 'Datoteke {0} ni mogoče prebrati: {e}',
        '{0} has no video_id column.': 'Datoteka {0} nima stolpca video_id.',
        'The main window did not answer.': 'Glavno okno se ni odzvalo.',

        // errors from YouTube and Google
        'No YouTube channel entered.': 'Kanal YouTube ni vpisan.',
        'Channel ID not found.': 'ID-ja kanala ni mogoče najti.',
        'Could not find a YouTube channel for "{0}".': 'Kanala YouTube »{0}« ni mogoče najti.',
        'Network error: {0}': 'Napaka omrežja: {0}',
        'A Google playlist import is already running.': 'Uvoz playlist iz Googla že poteka.',
        'The saved Google client has changed. Sign in again.': 'Shranjeni odjemalec Google se je spremenil. Prijavi se znova.',
        'Your Google sign-in expired. Open Update Playlists Data and sign in again.': 'Prijava v Google je potekla. Odpri »Posodobi podatke o playlistah« in se prijavi znova.',
        'Restoring your Google sign-in...': 'Obnavljam prijavo v Google ...',
        'Select a Google OAuth Desktop app JSON file.': 'Izberi datoteko JSON odjemalca Google OAuth vrste Desktop app.',
        'Choose your YouTube account in your browser and approve read-only access.': 'V brskalniku izberi račun YouTube in dovoli branje.',
        'Choose a Google OAuth client JSON for a Desktop app (not an API key, web client or token file).': 'Izberi JSON odjemalca Google OAuth vrste Desktop app (ne ključa API, spletnega odjemalca ali žetona).',
        'Choose a Google OAuth Desktop app JSON file.': 'Izberi datoteko JSON odjemalca Google OAuth vrste Desktop app.',
        'This is not a valid Google OAuth Desktop app JSON file.': 'To ni veljavna datoteka JSON odjemalca Google OAuth vrste Desktop app.',
        'Google sign-in canceled.': 'Prijava v Google je preklicana.',
        'Google took too long to respond. Try again.': 'Google se ni odzval pravočasno. Poskusi znova.',
        'Google did not authorize this sign-in. Check access to the OAuth project.': 'Google te prijave ni odobril. Preveri dostop do projekta OAuth.',
        'Google sign-in timed out. Try again.': 'Čas za prijavo v Google je potekel. Poskusi znova.',
        'Could not open your default browser. Open it and try again.': 'Privzetega brskalnika ni mogoče odpreti. Odpri ga in poskusi znova.',
        'Google could not finish sign-in. Check that the selected Desktop client is active and try again.': 'Google prijave ni dokončal. Preveri, ali je izbrani odjemalec aktiven, in poskusi znova.',
        'Google returned no access token.': 'Google ni vrnil žetona za dostop.',
        'Google did not return a YouTube read-only grant. Sign in again and approve read access.': 'Google ni potrdil pravice za branje YouTuba. Prijavi se znova in dovoli branje.',
        'Google no longer accepts this saved sign-in. Sign in again.': 'Google shranjene prijave ne sprejema več. Prijavi se znova.',
        'Google could not restore your sign-in right now. Try again.': 'Google trenutno ne more obnoviti prijave. Poskusi znova.',
        'YouTube rejected the sign-in. Sign in again.': 'YouTube je zavrnil prijavo. Prijavi se znova.',
        'YouTube API quota exceeded for this Google Cloud project.': 'Kvota YouTube API za ta projekt Google Cloud je porabljena.',
        'Enable YouTube Data API v3 in the OAuth client’s Google Cloud project.': 'V projektu Google Cloud tega odjemalca omogoči YouTube Data API v3.',
        'YouTube could not read {0} (HTTP {1}). No playlists were imported.': 'YouTube ni mogel prebrati {0} (HTTP {1}). Nobena playlista ni uvožena.',
        'YouTube returned an unexpected response. No playlists were imported.': 'YouTube je vrnil nepričakovan odgovor. Nobena playlista ni uvožena.',
        'YouTube did not return a complete playlist response.': 'YouTube ni vrnil popolnega seznama playlist.',
        'YouTube returned a playlist without an ID or title.': 'YouTube je vrnil playlisto brez ID-ja ali naslova.',
        'Looking up your signed-in YouTube channel...': 'Iščem tvoj kanal YouTube ...',
        'Sign in to the particular YouTube channel that owns the playlists.': 'Prijavi se v tisti kanal YouTube, ki ima te playliste.',
        'Listing your public, unlisted and private playlists...': 'Berem seznam javnih, skritih in zasebnih playlist ...',
        'Fetching playlist {0} of {1}...': 'Berem playlisto {0} od {1} ...',
        'Playlist data received.': 'Podatki o playlistah so prejeti.',
        'Done': 'Končano',
        'YouTube returned an invalid, incomplete or duplicate playlist. Existing playlist files were not changed.': 'YouTube je vrnil neveljavno, nepopolno ali podvojeno playlisto. Obstoječe datoteke niso spremenjene.',
        'No playlists to replace with. Existing playlist files were not changed.': 'Ni playlist za zamenjavo. Obstoječe datoteke niso spremenjene.',
        'Some incoming playlists could not be matched to unique CSV files. Existing playlist files were not changed.': 'Nekaterim playlistam ni bilo mogoče določiti lastne datoteke CSV. Obstoječe datoteke niso spremenjene.',
        'Could not read "{0}". Existing playlist files were not changed.': 'Datoteke »{0}« ni mogoče prebrati. Obstoječe datoteke niso spremenjene.',
        'Invalid playlist CSV "{0}". Existing playlist files were not changed.': 'Neveljaven CSV playliste »{0}«. Obstoječe datoteke niso spremenjene.',
        'Could not replace the playlist files.': 'Datotek s playlistami ni bilo mogoče zamenjati.',
        'Could not update playlist file "{0}".': 'Datoteke playliste »{0}« ni bilo mogoče posodobiti.',
        'Could not write the playlist index.': 'Glavnega seznama playlist ni bilo mogoče zapisati.',

        // search window
        'Search Songs': 'Iskanje pesmi',
        'Songs': 'Pesmi',
        'Other value...': 'Druga vrednost ...',
        'Browse...': 'Prebrskaj ...',
        'Save changes': 'Shrani spremembe',
        'Save changes ({0})': 'Shrani spremembe ({0})',
        'Thumbnail': 'Sličica',
        'Change thumbnail': 'Zamenjaj sličico',
        'Paste (Ctrl+V) or drop an image here': 'Prilepi sliko (Ctrl+V) ali jo povleci sem',
        'That is not an image.': 'To ni slika.',
        'This is not a PNG image.': 'To ni slika PNG.',
        'This song is not in the library.': 'Te pesmi ni v knjižnici.',
        'Loading...': 'Nalagam ...',
        'Saving...': 'Shranjujem ...',
        'Saved': 'Shranjeno',
        'Not everything was saved': 'Ni vse shranjeno',
        'Songs could not be loaded: {e}': 'Pesmi ni bilo mogoče naložiti: {e}',
        '"{0}" was not kept. Use YYYY, YYYY-MM or YYYY-MM-DD.': 'Vrednost »{0}« ni ohranjena. Uporabi LLLL, LLLL-MM ali LLLL-MM-DD.',
        '"{0}" is not a valid date.': '»{0}« ni veljaven datum.',
        '{0} cannot be edited.': 'Polja {0} ni mogoče urejati.',
        'No classification CSV is open, so classifications last only until the app closes. Export them in the main window.': 'Odprt ni noben CSV s klasifikacijami, zato te veljajo samo do zaprtja programa. Izvozi jih v nastavitvah glavnega okna.',
        'Do you want to save 1 change?': 'Želiš shraniti 1 spremembo?',
        'Do you want to save {0} changes?': 'Želiš shraniti spremembe? Neshranjenih: {0}.',
        'Close search': 'Zapiranje iskanja',
        'Discard': 'Zavrzi',
        'Yes': 'Da',
        'No': 'Ne',
        'Max volume': 'Max glasnost',
        'Artist': 'Izvajalec',
        'Original artist': 'Izvirni izvajalec',
        'Collaborators': 'Sodelujoči',
        'Kind': 'Vrsta',
        'Live': 'V živo',
        'Version date': 'Datum verzije',
        'Original date': 'Datum izvirnika',
        'Album track': 'Pesem albuma',
        'Published': 'Objavljeno',
        'YouTube channel': 'Kanal YouTube',
        'Review': 'Pregled',
        'To check': 'Za preveriti',
        'Version date from': 'Datum verzije po',
        'Version date source': 'Vir datuma verzije',
        'Original date from': 'Datum izvirnika po',
        'Original date source': 'Vir datuma izvirnika',
        'Kind from': 'Vrsta po',
        'Kind source': 'Vir vrste',
        'Review source': 'Vir pregleda',
        'Performers source': 'Vir izvajalcev',
        'Separate performances': 'Ločene izvedbe'
    };

    // Used only through tf(), with a column name as the value; as patterns they would also catch titles of songs.
    const SLOVENIAN_FORMATS = {
        'Select {0}': 'Izberi: {0}'
    };

    const PLACEHOLDER = /\{(\d|e)\}/g;
    const patterns = Object.keys(SLOVENIAN).filter(key => /\{(\d|e)\}/.test(key))
        .sort((a, b) => b.replace(PLACEHOLDER, '').length - a.replace(PLACEHOLDER, '').length) // the most precise first
        .map(key => ({
            names: [...key.matchAll(PLACEHOLDER)].map(match => match[1]),
            regex: new RegExp(`^${key.split(PLACEHOLDER).filter((_, i) => i % 2 === 0)
                .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('([\\s\\S]*?)')}$`),
            target: SLOVENIAN[key]
        }));

    const LANGUAGES = ['sl', 'en'];
    let language = 'en';
    const listeners = [];
    const missing = new Set();          // texts without a translation, for the tests

    const fill = (pattern, values) => pattern.replace(/\{(\d)\}/g, (_, index) => values[index]);

    /** Emoji and similar signs in front of a text stay as they are. */
    function t(text) {
        if (language === 'en' || !text) return text;
        const [, sign, plain] = /^([^\p{L}\p{N}"'“({#]*)([\s\S]*)$/u.exec(text);
        if (Object.hasOwn(SLOVENIAN, text)) return SLOVENIAN[text];
        if (Object.hasOwn(SLOVENIAN, plain)) return sign + SLOVENIAN[plain];
        for (const { regex, names, target } of patterns) {
            const found = regex.exec(plain);
            if (!found) continue;
            const nested = names.flatMap((name, i) => name === 'e' ? [t(found[i + 1])] : []);
            return sign + target.replace(PLACEHOLDER, (_, name) => name === 'e' ? nested.shift() : found[names.indexOf(name) + 1]);
        }
        if (/\p{L}{2}/u.test(text)) missing.add(text);
        return text;
    }

    function tf(pattern, ...values) {
        if (language === 'en') return fill(pattern, values);
        if (Object.hasOwn(SLOVENIAN_FORMATS, pattern)) return fill(SLOVENIAN_FORMATS[pattern], values.map(t));
        return fill(SLOVENIAN[pattern] ?? pattern, values);
    }

    // ------------------------------------------------------------------ elements
    const ATTRIBUTES = ['title', 'placeholder', 'aria-label'];
    const page = [];                    // texts written in the HTML file: { show(translated), text }

    const squeeze = text => text.replace(/\s+/g, ' ').trim();

    function readPage() {
        const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const node = walker.currentNode;
            const text = squeeze(node.data);
            if (!text || node.parentElement.closest('script, style, [data-no-translation]')) continue;
            const [, before, after] = /^(\s*)[\s\S]*?(\s*)$/.exec(node.data);
            page.push({ text, show: value => { node.data = before + value + after; } });
        }
        for (const element of document.querySelectorAll(ATTRIBUTES.map(name => `[${name}]`).join())) {
            if (element.closest('[data-no-translation]')) continue;
            for (const name of ATTRIBUTES) {
                if (element.hasAttribute(name)) page.push({ text: squeeze(element.getAttribute(name)), show: value => element.setAttribute(name, value) });
            }
        }
    }

    /** Each part is an English text or [pattern, ...values]; several parts are joined with a space. */
    function setText(element, ...parts) {
        element.dataset.text = JSON.stringify(parts);
        showText(element);
    }
    function showText(element) {
        element.textContent = JSON.parse(element.dataset.text).map(part => Array.isArray(part) ? tf(...part) : t(part)).join(' ');
    }

    function setLanguage(value) {
        if (!LANGUAGES.includes(value)) value = navigator.language.startsWith('sl') ? 'sl' : 'en';
        if (value === language) return;
        language = value;
        document.documentElement.lang = language;
        for (const { text, show } of page) show(t(text));
        document.querySelectorAll('[data-text]').forEach(showText);
        listeners.forEach(listener => listener());
    }

    readPage();
    Object.assign(window, { t, tf, setText });
    window.i18n = {
        setLanguage,
        missing,
        get language() { return language; },
        onChange: listener => listeners.push(listener)
    };
})();
