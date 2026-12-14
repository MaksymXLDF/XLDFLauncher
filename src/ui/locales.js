'use strict';

(function (scope) {
  // English source text followed by Ukrainian, Russian, Polish, German, and French.
  const languages = Object.freeze({ en: 'English', uk: 'Українська', ru: 'Русский', pl: 'Polski', de: 'Deutsch', fr: 'Français' });
  const codes = Object.keys(languages);
  const rows = `
Launcher|Лаунчер|Лаунчер|Program uruchamiający|Launcher|Lanceur
Launcher sections|Розділи лаунчера|Разделы лаунчера|Sekcje launchera|Launcher-Bereiche|Rubriques du lanceur
Play|Грати|Играть|Graj|Spielen|Jouer
Mods|Моди|Моды|Mody|Mods|Mods
Skins|Скіни|Скины|Skórki|Skins|Skins
Settings|Налаштування|Настройки|Ustawienia|Einstellungen|Paramètres
Account|Акаунт|Аккаунт|Konto|Konto|Compte
Logs|Журнали|Журналы|Logi|Protokolle|Journaux
Minecraft Folder|Папка Minecraft|Папка Minecraft|Folder Minecrafta|Minecraft-Ordner|Dossier Minecraft
Minecraft Version|Версія Minecraft|Версия Minecraft|Wersja Minecrafta|Minecraft-Version|Version de Minecraft
Mod Loader|Завантажувач модів|Загрузчик модов|Program ładujący mody|Mod-Loader|Chargeur de mods
Player Name|Нікнейм|Никнейм|Nazwa gracza|Spielername|Nom du joueur
Name used for local play.|Нік для локальної гри.|Имя для локальной игры.|Nazwa używana w grze lokalnej.|Name für das lokale Spiel.|Nom utilisé pour jouer en local.
Name from your Minecraft profile.|Ім’я з профілю Minecraft.|Имя из профиля Minecraft.|Nazwa z profilu Minecraft.|Name aus deinem Minecraft-Profil.|Nom de ton profil Minecraft.
Local Profile|Локальний профіль|Локальный профиль|Profil lokalny|Lokales Profil|Profil local
Language|Мова|Язык|Język|Sprache|Langue
Launcher language|Мова лаунчера|Язык лаунчера|Język launchera|Sprache des Launchers|Langue du lanceur
Add nickname|Додати нік|Добавить ник|Dodaj nazwę|Namen hinzufügen|Ajouter un pseudo
New nickname|Новий нік|Новый ник|Nowa nazwa|Neuer Name|Nouveau pseudo
Saved nicknames|Збережені ніки|Сохранённые ники|Zapisane nazwy|Gespeicherte Namen|Pseudos enregistrés
Choose a nickname|Вибери нік|Выбери ник|Wybierz nazwę|Namen auswählen|Choisir un pseudo
Choose or add a nickname first.|Спочатку вибери або додай нік.|Сначала выбери или добавь ник.|Najpierw wybierz lub dodaj nazwę.|Wähle oder erstelle zuerst einen Spielernamen.|Choisis ou ajoute d’abord un pseudo.
Remove {name}|Видалити {name}|Удалить {name}|Usuń {name}|{name} entfernen|Supprimer {name}
Use 3–16 letters, numbers, or underscores in your player name.|Нік має містити 3–16 латинських літер, цифр або знаків підкреслення.|Ник должен содержать 3–16 латинских букв, цифр или знаков подчёркивания.|Użyj 3–16 liter łacińskich, cyfr lub podkreśleń.|Nutze 3–16 lateinische Buchstaben, Ziffern oder Unterstriche.|Utilise 3 à 16 lettres latines, chiffres ou traits de soulignement.
You can save up to five nicknames.|Можна зберегти до п’яти ніків.|Можно сохранить до пяти ников.|Możesz zapisać do pięciu nazw.|Du kannst bis zu fünf Namen speichern.|Tu peux enregistrer jusqu’à cinq pseudos.
This nickname is already saved.|Цей нік уже збережено.|Этот ник уже сохранён.|Ta nazwa jest już zapisana.|Dieser Name ist bereits gespeichert.|Ce pseudo est déjà enregistré.
This nickname is no longer saved.|Цей нік уже видалено.|Этот ник уже удалён.|Ta nazwa została usunięta.|Dieser Name wurde bereits entfernt.|Ce pseudo a déjà été supprimé.
Invalid nickname action.|Невідома дія з ніком.|Неизвестное действие с ником.|Nieprawidłowa operacja na nazwie.|Ungültige Aktion für den Spielernamen.|Action de pseudo non valide.
Downloads|Завантаження|Загрузки|Pobrane pliki|Downloads|Téléchargements
Recent mod downloads|Останні завантажені моди|Недавно загруженные моды|Ostatnio pobrane mody|Zuletzt heruntergeladene Mods|Mods téléchargés récemment
No mods downloaded yet.|Завантажених модів ще немає.|Загруженных модов пока нет.|Nie pobrano jeszcze żadnych modów.|Noch keine Mods heruntergeladen.|Aucun mod téléchargé pour le moment.
Downloading a mod…|Завантаження мода…|Загрузка мода…|Pobieranie moda…|Mod wird heruntergeladen…|Téléchargement d’un mod…
Ready to Play|Готово до гри|Готово к игре|Gotowe do gry|Spielbereit|Prêt à jouer
Game files download on first launch.|Файли гри завантажаться під час першого запуску.|Файлы игры загрузятся при первом запуске.|Pliki gry zostaną pobrane przy pierwszym uruchomieniu.|Die Spieldateien werden beim ersten Start heruntergeladen.|Les fichiers du jeu sont téléchargés au premier lancement.
Required files download automatically.|Потрібні файли завантажаться автоматично.|Нужные файлы скачаются автоматически.|Wymagane pliki pobiorą się automatycznie.|Benötigte Dateien werden automatisch heruntergeladen.|Les fichiers nécessaires sont téléchargés automatiquement.
Cancel|Скасувати|Отмена|Anuluj|Abbrechen|Annuler
Memory|Пам’ять|Память|Pamięć|Arbeitsspeicher|Mémoire
Game Folder|Папка гри|Папка игры|Folder gry|Spielordner|Dossier du jeu
Mods Folder|Папка модів|Папка модов|Folder modów|Mod-Ordner|Dossier des mods
Choose a mod loader|Вибери завантажувач модів|Выбери загрузчик модов|Wybierz program ładujący mody|Mod-Loader auswählen|Choisir un chargeur de mods
Open Shaders Folder|Відкрити папку шейдерів|Открыть папку шейдеров|Otwórz folder shaderów|Shader-Ordner öffnen|Ouvrir le dossier des shaders
Choose folder|Вибрати папку|Выбрать папку|Wybierz folder|Ordner auswählen|Choisir un dossier
Search mods|Пошук модів|Поиск модов|Szukaj modów|Mods suchen|Rechercher des mods
Search Modrinth|Пошук у Modrinth|Поиск в Modrinth|Szukaj na Modrinth|Auf Modrinth suchen|Rechercher sur Modrinth
Search|Пошук|Поиск|Szukaj|Suchen|Rechercher
Load More|Показати більше|Показать ещё|Pokaż więcej|Mehr laden|Afficher plus
Skin preview|Попередній перегляд скіна|Предпросмотр скина|Podgląd skórki|Skin-Vorschau|Aperçu du skin
Minecraft skin preview. Drag or use the arrow keys to rotate.|Перегляд скіна Minecraft. Обертай мишею або клавішами зі стрілками.|Предпросмотр скина Minecraft. Вращай мышью или клавишами со стрелками.|Podgląd skórki Minecrafta. Przeciągaj, aby obrócić, lub użyj strzałek.|Minecraft-Skin-Vorschau. Ziehen oder Pfeiltasten zum Drehen verwenden.|Aperçu du skin Minecraft. Fais glisser ou utilise les flèches pour le tourner.
Drag to rotate|Перетягни, щоб обертати|Перетащи, чтобы вращать|Przeciągnij, aby obrócić|Zum Drehen ziehen|Fais glisser pour tourner
Reset View|Скинути вигляд|Сбросить вид|Zresetuj widok|Ansicht zurücksetzen|Réinitialiser la vue
Select a skin|Вибери скін|Выбери скин|Wybierz skórkę|Skin auswählen|Choisir un skin
Model|Модель|Модель|Model|Modell|Modèle
Classic|Класична|Классическая|Klasyczny|Klassisch|Classique
Slim|Тонка|Тонкая|Smukły|Schmal|Fin
Apply Skin|Застосувати скін|Применить скин|Zastosuj skórkę|Skin anwenden|Appliquer le skin
My Skins|Мої скіни|Мои скины|Moje skórki|Meine Skins|Mes skins
Import PNG|Імпортувати PNG|Импортировать PNG|Importuj PNG|PNG importieren|Importer un PNG
Import a 64 × 64 or 64 × 32 skin PNG to get started.|Додай PNG скіна розміром 64 × 64 або 64 × 32.|Добавь PNG скина размером 64 × 64 или 64 × 32.|Zaimportuj skórkę PNG 64 × 64 lub 64 × 32.|Importiere einen PNG-Skin in 64 × 64 oder 64 × 32.|Importe un skin PNG de 64 × 64 ou 64 × 32.
Remove Selected Skin|Видалити вибраний скін|Удалить выбранный скин|Usuń wybraną skórkę|Ausgewählten Skin entfernen|Supprimer le skin sélectionné
Minecraft launch settings|Параметри запуску Minecraft|Параметры запуска Minecraft|Ustawienia uruchamiania Minecrafta|Starteinstellungen für Minecraft|Paramètres de lancement de Minecraft
Memory allocated to Minecraft|Пам’ять, виділена для Minecraft|Память, выделенная для Minecraft|Pamięć przydzielona Minecraftowi|Minecraft zugewiesener Arbeitsspeicher|Mémoire allouée à Minecraft
Installed memory: {amount}|Установлена пам’ять: {amount}|Установленная память: {amount}|Zainstalowana pamięć: {amount}|Installierter Arbeitsspeicher: {amount}|Mémoire installée : {amount}
Browse|Огляд|Обзор|Przeglądaj|Durchsuchen|Parcourir
Automatic download|Автоматичне завантаження|Автоматическая загрузка|Automatyczne pobieranie|Automatischer Download|Téléchargement automatique
Auto|Авто|Авто|Auto|Automatisch|Auto
Custom Window Size|Власний розмір вікна|Свой размер окна|Własny rozmiar okna|Eigene Fenstergröße|Taille de fenêtre personnalisée
Width|Ширина|Ширина|Szerokość|Breite|Largeur
Height|Висота|Высота|Wysokość|Höhe|Hauteur
Fullscreen|На весь екран|Полноэкранный режим|Pełny ekran|Vollbild|Plein écran
Hide launcher while playing|Ховати лаунчер під час гри|Скрывать лаунчер во время игры|Ukryj launcher podczas gry|Launcher beim Spielen ausblenden|Masquer le lanceur pendant le jeu
Launcher Updates|Оновлення лаунчера|Обновления лаунчера|Aktualizacje launchera|Launcher-Updates|Mises à jour du lanceur
Open Update Log|Відкрити журнал оновлень|Открыть журнал обновлений|Otwórz dziennik aktualizacji|Update-Protokoll öffnen|Ouvrir le journal de mise à jour
Check for Updates|Перевірити оновлення|Проверить обновления|Sprawdź aktualizacje|Nach Updates suchen|Rechercher des mises à jour
Checking…|Перевірка…|Проверка…|Sprawdzanie…|Wird geprüft…|Vérification…
Save|Зберегти|Сохранить|Zapisz|Speichern|Enregistrer
Settings saved|Налаштування збережено|Настройки сохранены|Ustawienia zapisane|Einstellungen gespeichert|Paramètres enregistrés
Minecraft game output.|Вивід гри Minecraft.|Вывод игры Minecraft.|Dziennik gry Minecraft.|Spielausgabe von Minecraft.|Sortie du jeu Minecraft.
Game output will appear here after launch.|Журнал гри з’явиться після запуску.|Журнал игры появится после запуска.|Dziennik gry pojawi się po jej uruchomieniu.|Die Spielausgabe erscheint nach dem Start.|La sortie du jeu apparaîtra après le lancement.
Show Log File|Показати файл журналу|Показать файл журнала|Pokaż plik dziennika|Protokolldatei anzeigen|Afficher le fichier journal
Install Mod|Встановити мод|Установить мод|Zainstaluj mod|Mod installieren|Installer le mod
Installed loaders|Встановлені завантажувачі|Установленные загрузчики|Zainstalowane programy ładujące|Installierte Loader|Chargeurs installés
Installed Minecraft versions|Встановлені версії Minecraft|Установленные версии Minecraft|Zainstalowane wersje Minecrafta|Installierte Minecraft-Versionen|Versions installées de Minecraft
Download|Завантажити|Скачать|Pobierz|Herunterladen|Télécharger
Close|Закрити|Закрыть|Zamknij|Schließen|Fermer
Choose where to store Minecraft, Java, game assets, and your worlds.|Вибери, де зберігати Minecraft, Java, файли гри та світи.|Выбери, где хранить Minecraft, Java, файлы игры и миры.|Wybierz miejsce dla Minecrafta, Javy, plików gry i światów.|Wähle den Speicherort für Minecraft, Java, Spieldateien und Welten.|Choisis où stocker Minecraft, Java, les fichiers du jeu et tes mondes.
Location|Розташування|Расположение|Lokalizacja|Speicherort|Emplacement
Continue|Далі|Продолжить|Dalej|Weiter|Continuer
In Game|У грі|В игре|W grze|Im Spiel|En jeu
Launching…|Запуск…|Запуск…|Uruchamianie…|Wird gestartet…|Lancement…
Preparing Minecraft|Підготовка Minecraft|Подготовка Minecraft|Przygotowywanie Minecrafta|Minecraft wird vorbereitet|Préparation de Minecraft
Checking your account|Перевірка акаунта|Проверка аккаунта|Sprawdzanie konta|Konto wird geprüft|Vérification du compte
Minecraft is running|Minecraft запущено|Minecraft запущен|Minecraft działa|Minecraft läuft|Minecraft est en cours d’exécution
Minecraft closed|Minecraft закрито|Minecraft закрыт|Minecraft zamknięty|Minecraft wurde beendet|Minecraft est fermé
Launch cancelled|Запуск скасовано|Запуск отменён|Anulowano uruchamianie|Start abgebrochen|Lancement annulé
Launch failed|Помилка запуску|Ошибка запуска|Nie udało się uruchomić gry|Start fehlgeschlagen|Échec du lancement
Checking Java {number}|Перевірка Java {number}|Проверка Java {number}|Sprawdzanie Javy {number}|Java {number} wird geprüft|Vérification de Java {number}
Downloading Java {number}|Завантаження Java {number}|Загрузка Java {number}|Pobieranie Javy {number}|Java {number} wird heruntergeladen|Téléchargement de Java {number}
Installing Java {number}|Встановлення Java {number}|Установка Java {number}|Instalowanie Javy {number}|Java {number} wird installiert|Installation de Java {number}
Checking Minecraft Version|Перевірка версії Minecraft|Проверка версии Minecraft|Sprawdzanie wersji Minecrafta|Minecraft-Version wird geprüft|Vérification de la version de Minecraft
Checking Minecraft Files|Перевірка файлів Minecraft|Проверка файлов Minecraft|Sprawdzanie plików Minecrafta|Minecraft-Dateien werden geprüft|Vérification des fichiers de Minecraft
Downloading Minecraft Files|Завантаження файлів Minecraft|Загрузка файлов Minecraft|Pobieranie plików Minecrafta|Minecraft-Dateien werden heruntergeladen|Téléchargement des fichiers Minecraft
Downloading Mod Loader Files|Завантаження файлів завантажувача модів|Загрузка файлов загрузчика модов|Pobieranie plików programu ładującego mody|Mod-Loader-Dateien werden heruntergeladen|Téléchargement des fichiers du chargeur de mods
Installing Mod Loader|Встановлення завантажувача модів|Установка загрузчика модов|Instalowanie programu ładującego mody|Mod-Loader wird installiert|Installation du chargeur de mods
Downloading OptiFine|Завантаження OptiFine|Загрузка OptiFine|Pobieranie OptiFine|OptiFine wird heruntergeladen|Téléchargement d’OptiFine
Installing OptiFine|Встановлення OptiFine|Установка OptiFine|Instalowanie OptiFine|OptiFine wird installiert|Installation d’OptiFine
Preparing to Launch|Підготовка до запуску|Подготовка к запуску|Przygotowywanie do uruchomienia|Start wird vorbereitet|Préparation du lancement
Asset index|Індекс ресурсів|Индекс ресурсов|Indeks zasobów|Ressourcenindex|Index des ressources
{label} · {done} / {total} files|{label} · {done} / {total} файлів|{label} · {done} / {total} файлов|{label} · {done} z {total} plików|{label} · {done} / {total} Dateien|{label} · {done} / {total} fichiers
Project|Проєкт|Проект|Projekt|Projekt|Projet
Searching mods…|Пошук модів…|Поиск модов…|Szukanie modów…|Mods werden gesucht…|Recherche de mods…
No mods match this search.|За цим запитом модів немає.|По этому запросу модов нет.|Brak modów pasujących do wyszukiwania.|Keine passenden Mods gefunden.|Aucun mod ne correspond à cette recherche.
This mod is unavailable for this Minecraft version.|Мод недоступний для цієї версії Minecraft.|Мод недоступен для этой версии Minecraft.|Ten mod jest niedostępny dla tej wersji Minecrafta.|Dieser Mod ist für diese Minecraft-Version nicht verfügbar.|Ce mod est indisponible pour cette version de Minecraft.
No installed versions for this loader.|Для цього завантажувача немає встановлених версій.|Для этого загрузчика нет установленных версий.|Brak zainstalowanych wersji dla tego programu ładującego.|Für diesen Loader sind keine Versionen installiert.|Aucune version n’est installée pour ce chargeur.
Checking compatibility…|Перевірка сумісності…|Проверка совместимости…|Sprawdzanie zgodności…|Kompatibilität wird geprüft…|Vérification de la compatibilité…
Looking for installed Minecraft versions…|Пошук встановлених версій Minecraft…|Поиск установленных версий Minecraft…|Szukanie zainstalowanych wersji Minecrafta…|Installierte Minecraft-Versionen werden gesucht…|Recherche des versions installées de Minecraft…
Launch an installed mod loader first. Its Minecraft version will appear here.|Спочатку запусти Minecraft із завантажувачем модів. Його версія з’явиться тут.|Сначала запусти Minecraft с загрузчиком модов. Его версия появится здесь.|Najpierw uruchom Minecraft z programem ładującym mody. Jego wersja pojawi się tutaj.|Starte Minecraft zuerst mit einem Mod-Loader. Die Version erscheint dann hier.|Lance d’abord Minecraft avec un chargeur de mods. Sa version apparaîtra ici.
Resolving required dependencies…|Пошук потрібних залежностей…|Поиск необходимых зависимостей…|Sprawdzanie wymaganych zależności…|Benötigte Abhängigkeiten werden ermittelt…|Recherche des dépendances requises…
Mod and all dependencies downloaded|Завантажено мод і всі залежності|Мод и все зависимости загружены|Pobrano mod i wszystkie zależności|Mod und alle Abhängigkeiten wurden heruntergeladen|Mod et dépendances téléchargés
Mod downloaded|Мод завантажено|Мод загружен|Pobrano mod|Mod heruntergeladen|Mod téléchargé
Mod already installed|Мод уже встановлено|Мод уже установлен|Mod jest już zainstalowany|Mod ist bereits installiert|Mod déjà installé
Downloading {done} / {total} · {file}|Завантаження {done} / {total} · {file}|Загрузка {done} / {total} · {file}|Pobieranie {done} / {total} · {file}|Download {done} / {total} · {file}|Téléchargement {done} / {total} · {file}
Checking for updates…|Перевірка оновлень…|Проверка обновлений…|Sprawdzanie aktualizacji…|Updates werden gesucht…|Recherche de mises à jour…
Starting the launcher…|Запуск лаунчера…|Запуск лаунчера…|Uruchamianie launchera…|Launcher wird gestartet…|Démarrage du lanceur…
Launcher startup progress|Хід запуску лаунчера|Ход запуска лаунчера|Postęp uruchamiania launchera|Fortschritt beim Launcher-Start|Progression du démarrage du lanceur
XLDF Launcher Update|Оновлення XLDF Launcher|Обновление XLDF Launcher|Aktualizacja XLDF Launcher|Update für XLDF Launcher|Mise à jour de XLDF Launcher
Updating XLDF Launcher|Оновлення XLDF Launcher|Обновление XLDF Launcher|Aktualizowanie XLDF Launcher|XLDF Launcher wird aktualisiert|Mise à jour de XLDF Launcher
XLDF Launcher update progress|Хід оновлення XLDF Launcher|Ход обновления XLDF Launcher|Postęp aktualizacji XLDF Launcher|Updatefortschritt von XLDF Launcher|Progression de la mise à jour de XLDF Launcher
Preparing the updater…|Підготовка оновлювача…|Подготовка программы обновления…|Przygotowywanie instalatora aktualizacji…|Update-Programm wird vorbereitet…|Préparation de l’outil de mise à jour…
Open Launcher|Відкрити лаунчер|Открыть лаунчер|Otwórz launcher|Launcher öffnen|Ouvrir le lanceur
Could not reopen the launcher. Open it from the Start menu.|Не вдалося відкрити лаунчер. Запусти його з меню «Пуск».|Не удалось открыть лаунчер. Запусти его из меню «Пуск».|Nie udało się otworzyć launchera. Otwórz go z menu Start.|Der Launcher konnte nicht geöffnet werden. Öffne ihn über das Startmenü.|Impossible de rouvrir le lanceur. Ouvre-le depuis le menu Démarrer.
Automatic updates are available in GitHub builds.|Автооновлення доступні у збірках GitHub.|Автообновления доступны в сборках GitHub.|Automatyczne aktualizacje są dostępne w wersjach z GitHuba.|Automatische Updates sind für GitHub-Builds verfügbar.|Les mises à jour automatiques sont disponibles dans les versions GitHub.
Automatic updates require a build with a trusted update key.|Для автооновлень потрібна збірка з довіреним ключем.|Для автообновлений нужна сборка с доверенным ключом.|Automatyczne aktualizacje wymagają wersji z zaufanym kluczem.|Automatische Updates erfordern einen Build mit vertrauenswürdigem Update-Schlüssel.|Les mises à jour automatiques nécessitent une version avec une clé de confiance.
Check for new versions of XLDF Launcher.|Перевір наявність нових версій XLDF Launcher.|Проверь наличие новых версий XLDF Launcher.|Sprawdź dostępność nowych wersji XLDF Launcher.|Suche nach neuen Versionen von XLDF Launcher.|Recherche de nouvelles versions de XLDF Launcher.
Checking for launcher updates…|Перевірка оновлень лаунчера…|Проверка обновлений лаунчера…|Sprawdzanie aktualizacji launchera…|Launcher-Updates werden gesucht…|Recherche de mises à jour du lanceur…
XLDF Launcher is up to date.|Установлено останню версію XLDF Launcher.|Установлена последняя версия XLDF Launcher.|XLDF Launcher jest aktualny.|XLDF Launcher ist auf dem neuesten Stand.|XLDF Launcher est à jour.
XLDF Launcher {version} will update after the current operation.|XLDF Launcher оновиться до {version} після завершення поточної дії.|XLDF Launcher обновится до {version} после завершения текущего действия.|XLDF Launcher zaktualizuje się do wersji {version} po zakończeniu bieżącej operacji.|XLDF Launcher wird nach dem laufenden Vorgang auf {version} aktualisiert.|XLDF Launcher passera à la version {version} après l’opération en cours.
Opening updater for XLDF Launcher {version}…|Запуск оновлювача для XLDF Launcher {version}…|Запуск программы обновления XLDF Launcher {version}…|Otwieranie instalatora aktualizacji XLDF Launcher {version}…|Update-Programm für XLDF Launcher {version} wird geöffnet…|Ouverture de l’outil de mise à jour de XLDF Launcher {version}…
Preparing to update to XLDF Launcher {version}…|Підготовка оновлення до XLDF Launcher {version}…|Подготовка обновления до XLDF Launcher {version}…|Przygotowywanie aktualizacji do XLDF Launcher {version}…|Update auf XLDF Launcher {version} wird vorbereitet…|Préparation de la mise à jour vers XLDF Launcher {version}…
Waiting for the launcher to close…|Очікування закриття лаунчера…|Ожидание закрытия лаунчера…|Oczekiwanie na zamknięcie launchera…|Warten, bis der Launcher beendet ist…|Attente de la fermeture du lanceur…
Downloading XLDF Launcher {version}…|Завантаження XLDF Launcher {version}…|Загрузка XLDF Launcher {version}…|Pobieranie XLDF Launcher {version}…|XLDF Launcher {version} wird heruntergeladen…|Téléchargement de XLDF Launcher {version}…
Installing XLDF Launcher {version}…|Встановлення XLDF Launcher {version}…|Установка XLDF Launcher {version}…|Instalowanie XLDF Launcher {version}…|XLDF Launcher {version} wird installiert…|Installation de XLDF Launcher {version}…
Starting the updated launcher…|Запуск оновленого лаунчера…|Запуск обновлённого лаунчера…|Uruchamianie zaktualizowanego launchera…|Der aktualisierte Launcher wird gestartet…|Démarrage du lanceur mis à jour…
XLDF Launcher {version} is ready.|XLDF Launcher {version} готовий.|XLDF Launcher {version} готов.|XLDF Launcher {version} jest gotowy.|XLDF Launcher {version} ist bereit.|XLDF Launcher {version} est prêt.
Could not check for launcher updates. Try again.|Не вдалося перевірити оновлення. Спробуй ще раз.|Не удалось проверить обновления. Попробуй ещё раз.|Nie udało się sprawdzić aktualizacji. Spróbuj ponownie.|Updates konnten nicht geprüft werden. Versuche es erneut.|Impossible de rechercher les mises à jour. Réessaie.
Could not start the update. See the update log in Settings.|Не вдалося запустити оновлення. Переглянь журнал у налаштуваннях.|Не удалось запустить обновление. Смотри журнал в настройках.|Nie udało się uruchomić aktualizacji. Zobacz dziennik w ustawieniach.|Das Update konnte nicht gestartet werden. Öffne das Protokoll in den Einstellungen.|Impossible de démarrer la mise à jour. Consulte son journal dans les paramètres.
The launcher update could not finish.|Не вдалося завершити оновлення лаунчера.|Не удалось завершить обновление лаунчера.|Nie udało się dokończyć aktualizacji launchera.|Das Launcher-Update konnte nicht abgeschlossen werden.|La mise à jour du lanceur n’a pas pu se terminer.
Close the main launcher before updating.|Закрий головне вікно лаунчера перед оновленням.|Закрой главное окно лаунчера перед обновлением.|Zamknij główne okno launchera przed aktualizacją.|Schließe das Hauptfenster des Launchers vor dem Update.|Ferme la fenêtre principale du lanceur avant la mise à jour.
The new launcher did not report that it started.|Нова версія лаунчера не підтвердила запуск.|Новая версия лаунчера не подтвердила запуск.|Nowy launcher nie potwierdził uruchomienia.|Der neue Launcher hat seinen Start nicht bestätigt.|Le nouveau lanceur n’a pas confirmé son démarrage.
The update installer exited with code {code}.|Інсталятор оновлення завершився з кодом {code}.|Установщик обновления завершился с кодом {code}.|Instalator aktualizacji zakończył się z kodem {code}.|Das Update-Installationsprogramm wurde mit Code {code} beendet.|L’installateur de la mise à jour s’est arrêté avec le code {code}.
The update is not newer than the installed launcher.|Версія оновлення не новіша за встановлену.|Версия обновления не новее установленной.|Aktualizacja nie jest nowsza od zainstalowanej wersji.|Das Update ist nicht neuer als die installierte Version.|La mise à jour n’est pas plus récente que la version installée.
The launcher update signature could not be verified.|Не вдалося перевірити підпис оновлення лаунчера.|Не удалось проверить подпись обновления лаунчера.|Nie udało się zweryfikować podpisu aktualizacji.|Die Signatur des Launcher-Updates konnte nicht geprüft werden.|Impossible de vérifier la signature de la mise à jour.
The launcher update manifest is invalid.|Маніфест оновлення лаунчера недійсний.|Манифест обновления лаунчера недействителен.|Manifest aktualizacji launchera jest nieprawidłowy.|Das Launcher-Update-Manifest ist ungültig.|Le manifeste de la mise à jour est invalide.
Preparing the temporary updater folder: {detail}|Підготовка тимчасової папки оновлювача: {detail}|Подготовка временной папки обновления: {detail}|Przygotowywanie folderu tymczasowego aktualizacji: {detail}|Temporärer Update-Ordner wird vorbereitet: {detail}|Préparation du dossier temporaire de mise à jour : {detail}
Copying the updater runtime: {detail}|Копіювання файлів оновлювача: {detail}|Копирование файлов программы обновления: {detail}|Kopiowanie plików aktualizatora: {detail}|Dateien des Update-Programms werden kopiert: {detail}|Copie des fichiers de l’outil de mise à jour : {detail}
Saving the update request: {detail}|Збереження запиту на оновлення: {detail}|Сохранение запроса на обновление: {detail}|Zapisywanie żądania aktualizacji: {detail}|Update-Anfrage wird gespeichert: {detail}|Enregistrement de la demande de mise à jour : {detail}
Starting XLDF-Updater.exe: {detail}|Запуск XLDF-Updater.exe: {detail}|Запуск XLDF-Updater.exe: {detail}|Uruchamianie XLDF-Updater.exe: {detail}|XLDF-Updater.exe wird gestartet: {detail}|Démarrage de XLDF-Updater.exe : {detail}
Waiting for the updater window: {detail}|Очікування вікна оновлювача: {detail}|Ожидание окна программы обновления: {detail}|Oczekiwanie na okno aktualizatora: {detail}|Warten auf das Update-Fenster: {detail}|Attente de la fenêtre de mise à jour : {detail}
Saving the active update state: {detail}|Збереження стану оновлення: {detail}|Сохранение состояния обновления: {detail}|Zapisywanie stanu aktualizacji: {detail}|Update-Status wird gespeichert: {detail}|Enregistrement de l’état de la mise à jour : {detail}
The launcher update log is not available yet.|Журнал оновлень ще недоступний.|Журнал обновлений пока недоступен.|Dziennik aktualizacji nie jest jeszcze dostępny.|Das Update-Protokoll ist noch nicht verfügbar.|Le journal de mise à jour n’est pas encore disponible.
Windows could not open the update log.|Windows не зміг відкрити журнал оновлень.|Windows не удалось открыть журнал обновлений.|Windows nie mógł otworzyć dziennika aktualizacji.|Windows konnte das Update-Protokoll nicht öffnen.|Windows n’a pas pu ouvrir le journal de mise à jour.
An unknown error occurred.|Сталася невідома помилка.|Произошла неизвестная ошибка.|Wystąpił nieznany błąd.|Ein unbekannter Fehler ist aufgetreten.|Une erreur inconnue est survenue.
Could not start the launcher.|Не вдалося запустити лаунчер.|Не удалось запустить лаунчер.|Nie udało się uruchomić launchera.|Der Launcher konnte nicht gestartet werden.|Impossible de démarrer le lanceur.
Open this page from XLDF Launcher.|Відкрий цю сторінку через XLDF Launcher.|Открой эту страницу через XLDF Launcher.|Otwórz tę stronę z XLDF Launcher.|Öffne diese Seite aus XLDF Launcher.|Ouvre cette page depuis XLDF Launcher.
Apply to Minecraft Profile|Застосувати до профілю Minecraft|Применить к профилю Minecraft|Zastosuj do profilu Minecraft|Auf Minecraft-Profil anwenden|Appliquer au profil Minecraft
Save and Open Minecraft.net|Зберегти й відкрити Minecraft.net|Сохранить и открыть Minecraft.net|Zapisz i otwórz Minecraft.net|Speichern und Minecraft.net öffnen|Enregistrer et ouvrir Minecraft.net
Apply this skin to {name} for online play.|Застосувати цей скін до {name} для гри онлайн.|Применить этот скин к {name} для игры онлайн.|Zastosuj skórkę dla {name} w grze online.|Diesen Skin für {name} im Online-Spiel anwenden.|Appliquer ce skin à {name} pour jouer en ligne.
Sign in on Minecraft.net with a Java Edition account to upload your skin.|Увійди на Minecraft.net з акаунтом Java Edition, щоб завантажити скін.|Войди на Minecraft.net с аккаунтом Java Edition, чтобы загрузить скин.|Zaloguj się na Minecraft.net na konto Java Edition, aby przesłać skórkę.|Melde dich mit einem Java-Edition-Konto bei Minecraft.net an, um deinen Skin hochzuladen.|Connecte-toi sur Minecraft.net avec un compte Java Edition pour importer ton skin.
Applying your skin…|Застосування скіна…|Применение скина…|Stosowanie skórki…|Skin wird angewendet…|Application du skin…
Skin applied. Use your Microsoft profile when you next launch Minecraft.|Скін застосовано. Під час наступного запуску Minecraft використай профіль Microsoft.|Скин применён. При следующем запуске Minecraft используй профиль Microsoft.|Skórka zastosowana. Przy następnym uruchomieniu Minecrafta użyj profilu Microsoft.|Skin angewendet. Nutze beim nächsten Minecraft-Start dein Microsoft-Profil.|Skin appliqué. Utilise ton profil Microsoft au prochain lancement de Minecraft.
Upload the saved PNG on Minecraft.net and choose the {model} model.|Завантаж збережений PNG на Minecraft.net і вибери модель «{model}».|Загрузи сохранённый PNG на Minecraft.net и выбери модель «{model}».|Prześlij zapisany PNG na Minecraft.net i wybierz model „{model}”.|Lade die PNG-Datei auf Minecraft.net hoch und wähle das Modell „{model}“.|Importe le PNG sur Minecraft.net et choisis le modèle « {model} ».
Import a Minecraft skin|Імпортувати скін Minecraft|Импортировать скин Minecraft|Importuj skórkę Minecrafta|Minecraft-Skin importieren|Importer un skin Minecraft
Save the PNG for Minecraft.net|Зберегти PNG для Minecraft.net|Сохранить PNG для Minecraft.net|Zapisz PNG dla Minecraft.net|PNG für Minecraft.net speichern|Enregistrer le PNG pour Minecraft.net
PNG skin|Скін PNG|Скин PNG|Skórka PNG|PNG-Skin|Skin PNG
Choose a Minecraft folder|Вибери папку Minecraft|Выбери папку Minecraft|Wybierz folder Minecrafta|Minecraft-Ordner auswählen|Choisir un dossier Minecraft
Choose a Minecraft folder.|Вибери папку Minecraft.|Выбери папку Minecraft.|Wybierz folder Minecrafta.|Wähle einen Minecraft-Ordner.|Choisis un dossier Minecraft.
Choose a Minecraft folder first.|Спочатку вибери папку Minecraft.|Сначала выбери папку Minecraft.|Najpierw wybierz folder Minecrafta.|Wähle zuerst einen Minecraft-Ordner.|Choisis d’abord un dossier Minecraft.
Choose Java {number}|Вибери Java {number}|Выбери Java {number}|Wybierz Javę {number}|Java {number} auswählen|Choisir Java {number}
Finish the current operation first.|Спочатку заверши поточну дію.|Сначала закончи текущее действие.|Najpierw zakończ bieżącą operację.|Schließe zuerst den laufenden Vorgang ab.|Termine d’abord l’opération en cours.
Finish the current operation before changing settings.|Заверши поточну дію, перш ніж змінювати налаштування.|Закончи текущее действие, прежде чем менять настройки.|Zakończ bieżącą operację przed zmianą ustawień.|Schließe den laufenden Vorgang ab, bevor du Einstellungen änderst.|Termine l’opération en cours avant de modifier les paramètres.
Choose an official Minecraft release from the list.|Вибери офіційну версію Minecraft зі списку.|Выбери официальную версию Minecraft из списка.|Wybierz oficjalną wersję Minecrafta z listy.|Wähle eine offizielle Minecraft-Version aus der Liste.|Choisis une version officielle de Minecraft dans la liste.
Choose a compatible mod loader for this version.|Вибери сумісний завантажувач модів для цієї версії.|Выбери совместимый загрузчик модов для этой версии.|Wybierz zgodny program ładujący mody dla tej wersji.|Wähle einen kompatiblen Mod-Loader für diese Version.|Choisis un chargeur de mods compatible avec cette version.
Choose the Java executable using the file picker.|Вибери виконуваний файл Java у вікні вибору файлів.|Выбери исполняемый файл Java в окне выбора файлов.|Wybierz plik wykonywalny Javy w oknie wyboru plików.|Wähle die ausführbare Java-Datei im Dateidialog.|Choisis l’exécutable Java avec le sélecteur de fichiers.
Choose a Minecraft folder outside the XLDF Launcher installation.|Вибери папку Minecraft за межами папки встановлення XLDF Launcher.|Выбери папку Minecraft вне папки установки XLDF Launcher.|Wybierz folder Minecrafta poza folderem instalacyjnym XLDF Launcher.|Wähle einen Minecraft-Ordner außerhalb der Installation von XLDF Launcher.|Choisis un dossier Minecraft en dehors de l’installation de XLDF Launcher.
Choose {file} in the bin folder of your Java {number} installation.|Вибери {file} в папці bin своєї Java {number}.|Выбери {file} в папке bin своей Java {number}.|Wybierz {file} z folderu bin instalacji Javy {number}.|Wähle {file} im Ordner bin deiner Java-{number}-Installation.|Choisis {file} dans le dossier bin de ton installation Java {number}.
Choose 64-bit Java {number} or use automatic Java.|Вибери 64-бітну Java {number} або автоматичне завантаження Java.|Выбери 64-битную Java {number} или автоматическую загрузку Java.|Wybierz 64-bitową Javę {number} lub automatyczne pobieranie Javy.|Wähle Java {number} in 64 Bit oder den automatischen Java-Download.|Choisis Java {number} en 64 bits ou le téléchargement automatique de Java.
Minecraft exited with code {code}. Open Logs for details.|Minecraft завершився з кодом {code}. Подробиці в журналах.|Minecraft завершился с кодом {code}. Подробности в журналах.|Minecraft zakończył się z kodem {code}. Szczegóły znajdziesz w logach.|Minecraft wurde mit Code {code} beendet. Details findest du in den Protokollen.|Minecraft s’est arrêté avec le code {code}. Consulte les journaux pour en savoir plus.
Could not download {file} ({detail}).|Не вдалося завантажити {file} ({detail}).|Не удалось скачать {file} ({detail}).|Nie udało się pobrać pliku {file} ({detail}).|{file} konnte nicht heruntergeladen werden ({detail}).|Impossible de télécharger {file} ({detail}).
Could not read your saved settings. Choose your Minecraft folder again.|Не вдалося прочитати налаштування. Вибери папку Minecraft ще раз.|Не удалось прочитать настройки. Выбери папку Minecraft заново.|Nie udało się odczytać ustawień. Wybierz ponownie folder Minecrafta.|Gespeicherte Einstellungen konnten nicht gelesen werden. Wähle den Minecraft-Ordner erneut aus.|Impossible de lire les paramètres enregistrés. Choisis à nouveau le dossier Minecraft.
The Minecraft folder is unavailable. Choose another one in Settings.|Папка Minecraft недоступна. Вибери іншу в налаштуваннях.|Папка Minecraft недоступна. Выбери другую в настройках.|Folder Minecrafta jest niedostępny. Wybierz inny w ustawieniach.|Der Minecraft-Ordner ist nicht verfügbar. Wähle in den Einstellungen einen anderen.|Le dossier Minecraft est indisponible. Choisis-en un autre dans les paramètres.
Could not write next to the launcher. A game folder was created in Documents.|Не вдалося записати файли поруч із лаунчером. Папку гри створено в «Документах».|Не удалось записать файлы рядом с лаунчером. Папка игры создана в «Документах».|Nie udało się zapisać obok launchera. Utworzono folder gry w Dokumentach.|Neben dem Launcher konnte nicht geschrieben werden. Der Spielordner wurde in „Dokumente“ erstellt.|Écriture impossible à côté du lanceur. Un dossier de jeu a été créé dans Documents.
Could not create the Minecraft folder. Choose a writable folder.|Не вдалося створити папку Minecraft. Вибери папку з правом запису.|Не удалось создать папку Minecraft. Выбери папку с правом записи.|Nie udało się utworzyć folderu Minecrafta. Wybierz folder z prawem zapisu.|Der Minecraft-Ordner konnte nicht erstellt werden. Wähle einen beschreibbaren Ordner.|Impossible de créer le dossier Minecraft. Choisis un dossier accessible en écriture.
Could not apply the selected language.|Не вдалося змінити мову.|Не удалось сменить язык.|Nie udało się zmienić języka.|Die Sprache konnte nicht geändert werden.|Impossible de changer de langue.
The log file appears after Minecraft starts.|Файл журналу з’явиться після запуску Minecraft.|Файл журнала появится после запуска Minecraft.|Plik dziennika pojawi się po uruchomieniu Minecrafta.|Die Protokolldatei erscheint nach dem Minecraft-Start.|Le journal apparaîtra après le démarrage de Minecraft.
Windows could not open the folder.|Windows не зміг відкрити папку.|Windows не удалось открыть папку.|Windows nie mógł otworzyć folderu.|Windows konnte den Ordner nicht öffnen.|Windows n’a pas pu ouvrir le dossier.
Choose a saved skin first.|Спочатку вибери збережений скін.|Сначала выбери сохранённый скин.|Najpierw wybierz zapisaną skórkę.|Wähle zuerst einen gespeicherten Skin.|Choisis d’abord un skin enregistré.
Choose a 64 × 64 or 64 × 32 Minecraft skin PNG under 1 MB.|Вибери PNG скіна Minecraft 64 × 64 або 64 × 32 розміром до 1 МБ.|Выбери PNG скина Minecraft 64 × 64 или 64 × 32 размером до 1 МБ.|Wybierz skórkę Minecrafta w PNG 64 × 64 lub 64 × 32 o rozmiarze poniżej 1 MB.|Wähle einen Minecraft-Skin als PNG in 64 × 64 oder 64 × 32 unter 1 MB.|Choisis un skin Minecraft PNG de 64 × 64 ou 64 × 32 de moins de 1 Mo.
Choose a skin PNG under 1 MB.|Вибери PNG скіна розміром до 1 МБ.|Выбери PNG скина размером до 1 МБ.|Wybierz skórkę PNG mniejszą niż 1 MB.|Wähle einen PNG-Skin unter 1 MB.|Choisis un skin PNG de moins de 1 Mo.
This PNG could not be decoded.|Не вдалося прочитати цей PNG.|Не удалось прочитать этот PNG.|Nie udało się odczytać tego PNG.|Diese PNG-Datei konnte nicht gelesen werden.|Impossible de lire ce PNG.
Remove a skin before importing another one.|Видали один скін, щоб імпортувати новий.|Удали один скин, чтобы импортировать новый.|Usuń skórkę przed importowaniem kolejnej.|Entferne einen Skin, bevor du einen weiteren importierst.|Supprime un skin avant d’en importer un autre.
A required dependency is unavailable for this Minecraft version and loader.|Потрібна залежність недоступна для цієї версії Minecraft і завантажувача.|Нужная зависимость недоступна для этой версии Minecraft и загрузчика.|Wymagana zależność jest niedostępna dla tej wersji i programu ładującego.|Eine erforderliche Abhängigkeit ist für diese Version und diesen Mod-Loader nicht verfügbar.|Une dépendance est indisponible pour cette version de Minecraft et ce chargeur.
Required mods request conflicting versions of a dependency.|Потрібні моди вимагають несумісних версій залежності.|Нужные моды требуют несовместимых версий зависимости.|Wymagane mody potrzebują sprzecznych wersji zależności.|Benötigte Mods verlangen unterschiedliche Versionen derselben Abhängigkeit.|Les mods requis demandent des versions incompatibles d’une dépendance.
{file} already exists with different contents. Move it out of Mods before installing this release.|Файл {file} вже існує з іншим вмістом. Перемісти його з папки модів перед встановленням цієї версії.|Файл {file} уже существует с другим содержимым. Перемести его из папки модов перед установкой этой версии.|Plik {file} już istnieje i ma inną zawartość. Przenieś go poza folder modów przed instalacją.|{file} existiert bereits mit anderem Inhalt. Entferne die Datei vor der Installation aus dem Mods-Ordner.|Le fichier {file} existe déjà avec un autre contenu. Déplace-le hors du dossier des mods avant l’installation.
{host} returned HTTP {code}.|{host} відповів помилкою HTTP {code}.|{host} вернул ошибку HTTP {code}.|{host} zwrócił błąd HTTP {code}.|{host} hat HTTP {code} zurückgegeben.|{host} a renvoyé une erreur HTTP {code}.
The official OptiFine site did not provide this installer. Try again later.|Офіційний сайт OptiFine не надав цей інсталятор. Спробуй пізніше.|Официальный сайт OptiFine не предоставил установщик. Попробуй позже.|Oficjalna strona OptiFine nie udostępniła instalatora. Spróbuj później.|Die offizielle OptiFine-Website hat kein Installationsprogramm bereitgestellt. Versuche es später erneut.|Le site officiel d’OptiFine n’a pas fourni cet installateur. Réessaie plus tard.
OptiFine is unavailable for this Minecraft version.|OptiFine недоступний для цієї версії Minecraft.|OptiFine недоступен для этой версии Minecraft.|OptiFine jest niedostępny dla tej wersji Minecrafta.|OptiFine ist für diese Minecraft-Version nicht verfügbar.|OptiFine est indisponible pour cette version de Minecraft.
Libraries|Бібліотеки|Библиотеки|Biblioteki|Bibliotheken|Bibliothèques
Game assets|Ресурси гри|Ресурсы игры|Zasoby gry|Spielressourcen|Ressources du jeu
Game files|Файли гри|Файлы игры|Pliki gry|Spieldateien|Fichiers du jeu
Minecraft files|Файли Minecraft|Файлы Minecraft|Pliki Minecrafta|Minecraft-Dateien|Fichiers Minecraft
Assets|Ресурси|Ресурсы|Zasoby|Ressourcen|Ressources
Game and libraries|Гра й бібліотеки|Игра и библиотеки|Gra i biblioteki|Spiel und Bibliotheken|Jeu et bibliothèques
Textures, languages and sounds|Текстури, мови та звуки|Текстуры, языки и звуки|Tekstury, języki i dźwięki|Texturen, Sprachen und Sounds|Textures, langues et sons
Vanilla|Ваніла|Ваниль|Vanilla|Vanilla|Vanilla
Your Microsoft session needs attention. Sign in again.|Сесію Microsoft потрібно оновити. Увійди ще раз.|Сессию Microsoft нужно обновить. Войди ещё раз.|Sesja Microsoft wymaga odnowienia. Zaloguj się ponownie.|Deine Microsoft-Sitzung muss erneuert werden. Melde dich erneut an.|Ta session Microsoft doit être renouvelée. Connecte-toi à nouveau.
The Minecraft folder path is too long. Choose a shorter path in Settings.|Шлях до папки Minecraft задовгий. Вибери коротший у налаштуваннях.|Путь к папке Minecraft слишком длинный. Выбери путь покороче в настройках.|Ścieżka do folderu Minecrafta jest za długa. Wybierz krótszą w ustawieniach.|Der Pfad zum Minecraft-Ordner ist zu lang. Wähle in den Einstellungen einen kürzeren.|Le chemin du dossier Minecraft est trop long. Choisis-en un plus court dans les paramètres.
The Minecraft {version} profile is corrupt. Reinstall XLDF Launcher.|Профіль Minecraft {version} пошкоджено. Перевстанови XLDF Launcher.|Профиль Minecraft {version} повреждён. Переустанови XLDF Launcher.|Profil Minecrafta {version} jest uszkodzony. Zainstaluj ponownie XLDF Launcher.|Das Minecraft-Profil {version} ist beschädigt. Installiere XLDF Launcher erneut.|Le profil Minecraft {version} est corrompu. Réinstalle XLDF Launcher.
The Minecraft asset index is corrupt.|Індекс ресурсів Minecraft пошкоджено.|Индекс ресурсов Minecraft повреждён.|Indeks zasobów Minecrafta jest uszkodzony.|Der Minecraft-Ressourcenindex ist beschädigt.|L’index des ressources Minecraft est corrompu.
The update request could not be verified.|Не вдалося перевірити запит на оновлення.|Не удалось проверить запрос на обновление.|Nie udało się zweryfikować żądania aktualizacji.|Die Update-Anfrage konnte nicht geprüft werden.|Impossible de vérifier la demande de mise à jour.
The updater did not report its window ready within 60 seconds.|Вікно оновлювача не відкрилося протягом 60 секунд.|Окно программы обновления не открылось за 60 секунд.|Okno aktualizatora nie otworzyło się w ciągu 60 sekund.|Das Update-Fenster wurde nicht innerhalb von 60 Sekunden geöffnet.|La fenêtre de mise à jour ne s’est pas ouverte dans les 60 secondes.
The updater process stopped.|Процес оновлення зупинився.|Процесс обновления остановился.|Proces aktualizacji został zatrzymany.|Das Update-Programm wurde beendet.|Le processus de mise à jour s’est arrêté.
Updater exited with code {code}.|Оновлювач завершився з кодом {code}.|Программа обновления завершилась с кодом {code}.|Aktualizator zakończył działanie z kodem {code}.|Das Update-Programm wurde mit Code {code} beendet.|L’outil de mise à jour s’est arrêté avec le code {code}.
The project author does not allow this file to be downloaded through third-party launchers.|Автор проєкту заборонив завантажувати цей файл у сторонніх лаунчерах.|Автор проекта запретил скачивать файл через сторонние лаунчеры.|Autor projektu nie zezwala na pobieranie pliku przez zewnętrzne launchery.|Der Projektanbieter erlaubt keinen Download über Drittanbieter-Launcher.|L’auteur du projet n’autorise pas le téléchargement du fichier depuis un lanceur tiers.
This mod requires too many dependencies.|Цей мод має забагато залежностей.|У этого мода слишком много зависимостей.|Ten mod ma zbyt wiele zależności.|Dieser Mod benötigt zu viele Abhängigkeiten.|Ce mod requiert trop de dépendances.
Invalid mod search.|Некоректний пошуковий запит.|Некорректный поисковый запрос.|Nieprawidłowe wyszukiwanie.|Ungültige Mod-Suche.|Recherche de mods invalide.
The mods folder must be a real folder.|Папка модів має бути звичайною папкою.|Папка модов должна быть обычной папкой.|Folder modów musi być zwykłym folderem.|Der Mod-Ordner muss ein regulärer Ordner sein.|Le dossier de mods doit être un dossier ordinaire.
The catalog returned an untrusted mod download link.|Каталог повернув недовірене посилання для завантаження мода.|Каталог вернул недоверенную ссылку для скачивания мода.|Katalog zwrócił niezaufany link do pobrania moda.|Der Katalog hat einen nicht vertrauenswürdigen Download-Link zurückgegeben.|Le catalogue a renvoyé un lien de téléchargement non fiable.
The catalog returned an invalid mod filename.|Каталог повернув недійсну назву файлу мода.|Каталог вернул недопустимое имя файла мода.|Katalog zwrócił nieprawidłową nazwę pliku moda.|Der Katalog hat einen ungültigen Mod-Dateinamen zurückgegeben.|Le catalogue a renvoyé un nom de fichier de mod invalide.
checksum mismatch|контрольна сума не збігається|контрольная сумма не совпадает|niezgodna suma kontrolna|Prüfsumme stimmt nicht überein|somme de contrôle incorrecte
Could not prepare {name} for Minecraft {version}. {detail}|Не вдалося підготувати {name} для Minecraft {version}. {detail}|Не удалось подготовить {name} для Minecraft {version}. {detail}|Nie udało się przygotować {name} dla Minecrafta {version}. {detail}|{name} konnte für Minecraft {version} nicht vorbereitet werden. {detail}|Impossible de préparer {name} pour Minecraft {version}. {detail}
Try again.|Спробуй ще раз.|Попробуй ещё раз.|Spróbuj ponownie.|Versuche es erneut.|Réessaie.
Sign in with your Minecraft Java Edition account first.|Спочатку увійди з акаунтом Minecraft Java Edition.|Сначала войди с аккаунтом Minecraft Java Edition.|Najpierw zaloguj się na konto Minecraft Java Edition.|Melde dich zuerst mit deinem Minecraft-Java-Edition-Konto an.|Connecte-toi d’abord avec ton compte Minecraft Java Edition.
Sign in with Microsoft or choose the local profile.|Увійди через Microsoft або вибери локальний профіль.|Войди через Microsoft или выбери локальный профиль.|Zaloguj się w Microsoft lub wybierz profil lokalny.|Melde dich mit Microsoft an oder wähle das lokale Profil.|Connecte-toi avec Microsoft ou choisis un profil local.
Sign in with Microsoft first.|Спочатку увійди через Microsoft.|Сначала войди через Microsoft.|Najpierw zaloguj się w Microsoft.|Melde dich zuerst mit Microsoft an.|Connecte-toi d’abord avec Microsoft.
Could not connect to Minecraft Services. Try again.|Не вдалося з’єднатися з Minecraft Services. Спробуй ще раз.|Не удалось подключиться к Minecraft Services. Попробуй ещё раз.|Nie udało się połączyć z Minecraft Services. Spróbuj ponownie.|Keine Verbindung zu Minecraft Services möglich. Versuche es erneut.|Impossible de se connecter à Minecraft Services. Réessaie.
Minecraft rejected this skin. Check the PNG and model.|Minecraft відхилив скін. Перевір PNG і модель.|Minecraft отклонил скин. Проверь PNG и модель.|Minecraft odrzucił skórkę. Sprawdź PNG i model.|Minecraft hat den Skin abgelehnt. Prüfe PNG und Modell.|Minecraft a refusé ce skin. Vérifie le PNG et le modèle.
Sign in with your Minecraft Java Edition account again.|Увійди в акаунт Minecraft Java Edition ще раз.|Войди в аккаунт Minecraft Java Edition ещё раз.|Zaloguj się ponownie na konto Minecraft Java Edition.|Melde dich erneut mit deinem Minecraft-Java-Edition-Konto an.|Reconnecte-toi à ton compte Minecraft Java Edition.
Minecraft is limiting skin changes. Try again in a moment.|Minecraft обмежив зміну скінів. Спробуй трохи пізніше.|Minecraft ограничил смену скинов. Попробуй немного позже.|Minecraft ogranicza zmiany skórek. Spróbuj ponownie za chwilę.|Minecraft begrenzt die Anzahl der Skin-Änderungen. Versuche es gleich erneut.|Minecraft limite les changements de skin. Réessaie dans un instant.
Minecraft Services could not apply the skin. Try again.|Minecraft Services не зміг застосувати скін. Спробуй ще раз.|Minecraft Services не удалось применить скин. Попробуй ещё раз.|Minecraft Services nie mógł zastosować skórki. Spróbuj ponownie.|Minecraft Services konnte den Skin nicht anwenden. Versuche es erneut.|Minecraft Services n’a pas pu appliquer le skin. Réessaie.
Invalid settings.|Некоректні налаштування.|Некорректные настройки.|Nieprawidłowe ustawienia.|Ungültige Einstellungen.|Paramètres invalides.
Invalid project link.|Некоректне посилання на проєкт.|Некорректная ссылка на проект.|Nieprawidłowy link do projektu.|Ungültiger Projektlink.|Lien de projet invalide.
Unknown folder.|Невідома папка.|Неизвестная папка.|Nieznany folder.|Unbekannter Ordner.|Dossier inconnu.
The runtime cache folder is invalid.|Папка кешу лаунчера недійсна.|Папка кэша лаунчера недействительна.|Folder pamięci podręcznej launchera jest nieprawidłowy.|Der Cache-Ordner des Launchers ist ungültig.|Le dossier de cache du lanceur est invalide.
The managed Java folder is invalid.|Папка Java лаунчера недійсна.|Папка Java лаунчера недействительна.|Zarządzany folder Javy jest nieprawidłowy.|Der verwaltete Java-Ordner ist ungültig.|Le dossier Java géré par le lanceur est invalide.
The Java runtime folder is invalid.|Папка середовища Java недійсна.|Папка среды Java недействительна.|Folder środowiska Java jest nieprawidłowy.|Der Ordner der Java-Laufzeit ist ungültig.|Le dossier de l’environnement Java est invalide.
The Java runtime contains unsupported files.|Середовище Java містить непідтримувані файли.|Среда Java содержит неподдерживаемые файлы.|Środowisko Java zawiera nieobsługiwane pliki.|Die Java-Laufzeit enthält nicht unterstützte Dateien.|L’environnement Java contient des fichiers non pris en charge.
Invalid mod or file identifier.|Недійсний ідентифікатор мода або файлу.|Недействительный идентификатор мода или файла.|Nieprawidłowy identyfikator moda lub pliku.|Ungültige Mod- oder Datei-ID.|Identifiant de mod ou de fichier invalide.
Vanilla Minecraft does not use mods. Choose a mod loader first.|Ванільний Minecraft не підтримує моди. Спочатку вибери завантажувач модів.|Ванильный Minecraft не поддерживает моды. Сначала выбери загрузчик модов.|Vanilla Minecraft nie obsługuje modów. Najpierw wybierz program ładujący mody.|Vanilla-Minecraft unterstützt keine Mods. Wähle zuerst einen Mod-Loader.|Minecraft vanilla ne prend pas en charge les mods. Choisis d’abord un chargeur de mods.
Choose a mod loader that supports mods.|Вибери завантажувач, який підтримує моди.|Выбери загрузчик с поддержкой модов.|Wybierz program ładujący z obsługą modów.|Wähle einen Loader mit Mod-Unterstützung.|Choisis un chargeur compatible avec les mods.
Choose a compatible mod loader for this Minecraft version.|Вибери сумісний завантажувач модів для цієї версії Minecraft.|Выбери совместимый загрузчик модов для этой версии Minecraft.|Wybierz zgodny program ładujący mody dla tej wersji Minecrafta.|Wähle einen kompatiblen Mod-Loader für diese Minecraft-Version.|Choisis un chargeur de mods compatible avec cette version de Minecraft.
Choose a model supported by this skin.|Вибери модель, яку підтримує цей скін.|Выбери модель, которую поддерживает этот скин.|Wybierz model zgodny z tą skórką.|Wähle ein Modell, das dieser Skin unterstützt.|Choisis un modèle compatible avec ce skin.
Choose a valid Minecraft skin and model.|Вибери дійсний скін і модель Minecraft.|Выбери допустимый скин и модель Minecraft.|Wybierz poprawną skórkę i model Minecrafta.|Wähle einen gültigen Minecraft-Skin und ein Modell.|Choisis un skin Minecraft et un modèle valides.
Invalid OptiFine installer size.|Недійсний розмір інсталятора OptiFine.|Недопустимый размер установщика OptiFine.|Nieprawidłowy rozmiar instalatora OptiFine.|Ungültige Größe des OptiFine-Installationsprogramms.|Taille de l’installateur OptiFine invalide.
The OptiFine installer does not match Minecraft {version}.|Інсталятор OptiFine не відповідає Minecraft {version}.|Установщик OptiFine не соответствует Minecraft {version}.|Instalator OptiFine nie pasuje do Minecrafta {version}.|Das OptiFine-Installationsprogramm passt nicht zu Minecraft {version}.|L’installateur OptiFine ne correspond pas à Minecraft {version}.
The official OptiFine site returned HTTP {code}. Try again later.|Офіційний сайт OptiFine відповів помилкою HTTP {code}. Спробуй пізніше.|Официальный сайт OptiFine вернул ошибку HTTP {code}. Попробуй позже.|Oficjalna strona OptiFine zwróciła błąd HTTP {code}. Spróbuj później.|Die offizielle OptiFine-Website meldet HTTP {code}. Versuche es später erneut.|Le site officiel d’OptiFine a renvoyé HTTP {code}. Réessaie plus tard.
A required dependency has no installable project: {file}|Для потрібної залежності немає доступного проєкту: {file}|Для нужной зависимости нет проекта для установки: {file}|Brak projektu do zainstalowania dla wymaganej zależności: {file}|Für eine benötigte Abhängigkeit gibt es kein installierbares Projekt: {file}|Une dépendance n’a pas de projet installable : {file}
Two of the required files use the same name: {file}|Два потрібні файли мають однакову назву: {file}|Два нужных файла имеют одинаковое имя: {file}|Dwa wymagane pliki mają tę samą nazwę: {file}|Zwei benötigte Dateien haben denselben Namen: {file}|Deux fichiers requis portent le même nom : {file}
Received an invalid file path.|Отримано недійсний шлях до файлу.|Получен недействительный путь к файлу.|Otrzymano nieprawidłową ścieżkę do pliku.|Ein ungültiger Dateipfad wurde empfangen.|Chemin de fichier reçu invalide.
Untrusted download redirect|Недовірене перенаправлення завантаження|Недоверенное перенаправление загрузки|Niezaufane przekierowanie pobierania|Nicht vertrauenswürdige Download-Weiterleitung|Redirection de téléchargement non fiable
Too many download redirects|Забагато перенаправлень завантаження|Слишком много перенаправлений загрузки|Za dużo przekierowań pobierania|Zu viele Download-Weiterleitungen|Trop de redirections de téléchargement
download exceeds the expected size|файл перевищує очікуваний розмір|файл превышает ожидаемый размер|plik przekracza oczekiwany rozmiar|Datei überschreitet die erwartete Größe|le fichier dépasse la taille attendue
The archive contains unsupported files.|Архів містить непідтримувані файли.|В архиве есть неподдерживаемые файлы.|Archiwum zawiera nieobsługiwane pliki.|Das Archiv enthält nicht unterstützte Dateien.|L’archive contient des fichiers non pris en charge.
The installer requested an unexpected Java runtime.|Інсталятор запросив неочікуване середовище Java.|Установщик запросил неожиданную среду Java.|Instalator zażądał nieoczekiwanego środowiska Java.|Das Installationsprogramm hat eine unerwartete Java-Laufzeit angefordert.|L’installateur a demandé un environnement Java inattendu.
No compatible loader release was found.|Сумісну версію завантажувача не знайдено.|Совместимая версия загрузчика не найдена.|Nie znaleziono zgodnej wersji programu ładującego.|Keine kompatible Version des Loaders gefunden.|Aucune version compatible du chargeur n’a été trouvée.
Missing native libraries for {name}.|Бракує системних бібліотек для {name}.|Не хватает системных библиотек для {name}.|Brakuje bibliotek natywnych dla {name}.|Native Bibliotheken für {name} fehlen.|Bibliothèques natives manquantes pour {name}.
The mod loader library {file} is missing.|Бібліотека завантажувача {file} відсутня.|Библиотека загрузчика {file} отсутствует.|Brakuje biblioteki programu ładującego: {file}.|Die Mod-Loader-Bibliothek {file} fehlt.|La bibliothèque du chargeur {file} est manquante.
The Java {number} archive is missing java.exe.|В архіві Java {number} немає java.exe.|В архиве Java {number} нет java.exe.|W archiwum Javy {number} brakuje java.exe.|Im Java-{number}-Archiv fehlt java.exe.|L’archive Java {number} ne contient pas java.exe.
Choose {file} from your Java installation.|Вибери {file} з інсталяції Java.|Выбери {file} из установки Java.|Wybierz {file} z instalacji Javy.|Wähle {file} aus deiner Java-Installation.|Choisis {file} dans ton installation Java.
Could not start Java ({detail}). Choose a working java.exe or use automatic Java.|Не вдалося запустити Java ({detail}). Вибери справний java.exe або автоматичне завантаження Java.|Не удалось запустить Java ({detail}). Выбери рабочий java.exe или автоматическую загрузку Java.|Nie udało się uruchomić Javy ({detail}). Wybierz działający plik java.exe lub automatyczne pobieranie Javy.|Java konnte nicht gestartet werden ({detail}). Wähle eine funktionierende java.exe oder den automatischen Java-Download.|Impossible de démarrer Java ({detail}). Choisis un java.exe fonctionnel ou le téléchargement automatique de Java.
Java {number} is unavailable for automatic download on Windows x64.|Java {number} недоступна для автоматичного завантаження на Windows x64.|Java {number} недоступна для автоматической загрузки на Windows x64.|Java {number} nie jest dostępna do automatycznego pobrania w Windows x64.|Java {number} ist unter Windows x64 nicht automatisch verfügbar.|Java {number} n’est pas disponible en téléchargement automatique sous Windows x64.
Sign in to Microsoft again.|Увійди в Microsoft повторно.|Войди в Microsoft повторно.|Zaloguj się ponownie w Microsoft.|Melde dich erneut bei Microsoft an.|Connecte-toi à nouveau à Microsoft.
The Minecraft login token is invalid.|Токен входу в Minecraft недійсний.|Токен входа в Minecraft недействителен.|Token logowania do Minecrafta jest nieprawidłowy.|Das Minecraft-Anmeldetoken ist ungültig.|Le jeton de connexion Minecraft n’est pas valide.
Statistics|Статистика|Статистика|Statystyki|Statistiken|Statistiques
Launcher Online|Онлайн лаунчера|Онлайн лаунчера|Online w launcherze|Launcher online|En ligne sur le lanceur
In launcher|У лаунчері|В лаунчере|W launcherze|Im Launcher|Dans le lanceur
In Minecraft|У Minecraft|В Minecraft|W Minecrafcie|In Minecraft|Dans Minecraft
Checking online count…|Перевірка онлайну…|Проверка онлайна…|Sprawdzanie liczby online…|Online-Zahl wird geprüft…|Vérification du nombre en ligne…
Last known online count|Останні отримані дані про онлайн|Последние полученные данные об онлайне|Ostatni znany stan online|Zuletzt bekannter Online-Stand|Dernier nombre de joueurs en ligne connu
XLDF Launcher {version} is available.|Доступна версія XLDF Launcher {version}.|Доступна версия XLDF Launcher {version}.|Dostępny jest XLDF Launcher {version}.|XLDF Launcher {version} ist verfügbar.|XLDF Launcher {version} est disponible.
Update now|Оновити зараз|Обновить сейчас|Zaktualizuj teraz|Jetzt aktualisieren|Mettre à jour maintenant
Update later|Оновити пізніше|Обновить позже|Zaktualizuj później|Später aktualisieren|Mettre à jour plus tard
Times you can still postpone: {count}|Залишилося відкладень: {count}|Можно отложить ещё раз: {count}|Pozostałe odroczenia: {count}|Verbleibende Aufschübe: {count}|Reports restants : {count}
This launcher update is now required.|Тепер потрібно оновити лаунчер.|Теперь нужно обновить лаунчер.|Aktualizacja programu jest teraz wymagana.|Dieses Launcher-Update ist jetzt erforderlich.|Cette mise à jour du lanceur est maintenant obligatoire.
Launcher update postponed.|Оновлення лаунчера відкладено.|Обновление лаунчера отложено.|Aktualizacja została odroczona.|Das Launcher-Update wurde verschoben.|La mise à jour du lanceur est reportée.
Count me as online|Враховувати мене в онлайні|Учитывать меня в онлайне|Uwzględniaj mnie w liczniku online|Mich als online zählen|Me compter en ligne
Shares a temporary session ID and your current activity. You can turn this off anytime.|Надсилає тимчасовий ідентифікатор сесії та стан активності. Це можна вимкнути будь-коли.|Отправляет временный идентификатор сеанса и состояние активности. Можно отключить в любое время.|Przesyła tymczasowy identyfikator sesji i stan aktywności. Możesz to wyłączyć w każdej chwili.|Teilt eine temporäre Sitzungs-ID und den Aktivitätsstatus. Du kannst dies jederzeit deaktivieren.|Partage un identifiant temporaire de session et ton état d’activité. Tu peux désactiver cette option à tout moment.
Privacy Policy|Політика конфіденційності|Политика конфиденциальности|Polityka prywatności|Datenschutzerklärung|Politique de confidentialité
Your Statistics|Твоя статистика|Твоя статистика|Twoje statystyki|Deine Statistiken|Tes statistiques
Chart period|Період діаграм|Период диаграмм|Zakres wykresów|Diagrammzeitraum|Période des graphiques
24 hours|24 години|24 часа|24 godziny|24 Stunden|24 heures
7 days|7 днів|7 дней|7 dni|7 Tage|7 jours
30 days|30 днів|30 дней|30 dni|30 Tage|30 jours
Minecraft Playtime|Час у Minecraft|Время в Minecraft|Czas gry w Minecrafta|Minecraft-Spielzeit|Temps de jeu dans Minecraft
Mods Downloaded|Завантажені моди|Скачанные моды|Pobrane mody|Heruntergeladene Mods|Mods téléchargés
Highlights|Рекорди|Рекорды|Rekordy|Bestwerte|Records
Highlights period|Період рекордів|Период рекордов|Okres rekordów|Zeitraum für Bestwerte|Période des records
Longest Session|Найдовша сесія|Самая долгая сессия|Najdłuższa sesja|Längste Sitzung|Session la plus longue
Most Played Day|Найактивніший день|Самый активный день|Najaktywniejszy dzień|Aktivster Tag|Jour le plus joué
No playtime yet|Ігрового часу ще немає|Времени игры пока нет|Brak czasu gry|Noch keine Spielzeit|Aucun temps de jeu
Select a point on the chart|Вибери точку на графіку|Выбери точку на графике|Wybierz punkt na wykresie|Wähle einen Punkt im Diagramm|Choisis un point sur le graphique
Could not load local statistics.|Не вдалося завантажити локальну статистику.|Не удалось загрузить локальную статистику.|Nie udało się wczytać lokalnych statystyk.|Lokale Statistiken konnten nicht geladen werden.|Impossible de charger les statistiques locales.
Could not change online sharing.|Не вдалося змінити участь у лічильнику онлайну.|Не удалось изменить участие в счётчике онлайна.|Nie udało się zmienić udziału w liczniku online.|Die Online-Freigabe konnte nicht geändert werden.|Impossible de modifier la participation au compteur en ligne.
Could not open the privacy policy.|Не вдалося відкрити політику конфіденційності.|Не удалось открыть политику конфиденциальности.|Nie udało się otworzyć polityki prywatności.|Die Datenschutzerklärung konnte nicht geöffnet werden.|Impossible d’ouvrir la politique de confidentialité.
`.trim().split('\n');
  const translations = new Map();
  const patterns = [];
  const placeholder = /\{([a-z]+)\}/g;
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  for (const row of rows) {
    const messages = row.split('|');
    const key = messages[0];
    if (messages.length !== codes.length || translations.has(key)) throw new Error('Invalid translation: ' + key);
    translations.set(key, messages);
    if (!key.includes('{')) continue;
    const keys = [...key.matchAll(placeholder)].map(match => match[1]);
    const source = key.split(placeholder).filter((_, i) => i % 2 === 0).map(escape).join('(.+?)');
    patterns.push({ key, keys, pattern: new RegExp('^' + source + '$', 's') });
  }

  // Prefer fixed prefixes over templates that start with user-provided values.
  patterns.sort((a, b) => b.key.indexOf('{') - a.key.indexOf('{'));

  function language(value) {
    return typeof value === 'string' && Object.hasOwn(languages, value) ? value : 'en';
  }

  function translate(locale, key, values) {
    if (typeof key !== 'string' || !key) return '';
    const index = codes.indexOf(language(locale));
    const messages = translations.get(key);
    if (messages) {
      return messages[index].replace(placeholder, (match, field) => {
        if (!values || !Object.hasOwn(values, field)) return match;
        const value = values[field];
        return ['label', 'model', 'detail'].includes(field) ? translate(locale, String(value)) : String(value);
      });
    }
    for (const entry of patterns) {
      const match = entry.pattern.exec(key);
      if (match) {
        const fields = Object.fromEntries(entry.keys.map((field, i) => [field, match[i + 1]]));
        return translate(locale, entry.key, fields);
      }
    }
    return key;
  }

  function createLocalizer(document) {
    const bindings = [];
    const dynamic = new WeakMap();
    let locale = 'en';
    const format = (text, values) => translate(locale, text, values);
    const walker = document.createTreeWalker(document.body, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const source = node.data.trim();
      if (!translations.has(source)) continue;
      const target = node;
      const original = target.data;
      bindings.push(() => { target.data = original.replace(source, format(source)); });
    }
    for (const element of document.querySelectorAll('[aria-label], [placeholder], [title]')) {
      for (const attribute of ['aria-label', 'placeholder', 'title']) {
        const source = element.getAttribute(attribute);
        if (translations.has(source)) bindings.push(() => element.setAttribute(attribute, format(source)));
      }
    }
    return {
      use(value) {
        locale = language(value);
        document.documentElement.lang = locale;
        for (const render of bindings) render();
        for (const element of document.querySelectorAll('[data-localized-message]')) {
          const [text, values] = dynamic.get(element);
          element.textContent = format(text, values);
        }
      },
      text: format,
      set(element, text, values) {
        element.setAttribute('data-localized-message', '');
        dynamic.set(element, [text, values]);
        element.textContent = format(text, values);
      }
    };
  }

  const api = { languages, language, translate, createLocalizer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else scope.XLDFLocale = api;
})(globalThis);
