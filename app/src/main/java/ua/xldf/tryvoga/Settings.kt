package ua.xldf.tryvoga

import android.Manifest
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.provider.Settings as SystemSettings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import java.io.File
import java.time.Instant
import kotlin.math.roundToInt

@Composable
fun SettingsScreen(geo: List<Area>, settings: Settings, snapshot: Snapshot, live: Boolean,
    connection: Connection, network: Boolean) {
    val context = LocalContext.current
    val v = LocalVisuals.current
    val store = context.store
    val scope = rememberCoroutineScope()
    val en = v.en
    val firebase by store.firebase.collectAsState()
    var box by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var customEnd by remember { mutableStateOf(false) }
    var player by remember { mutableStateOf<MediaPlayer?>(null) }
    var testAfterPermission by remember { mutableStateOf("") }
    DisposableEffect(Unit) { onDispose { player?.release() } }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted && testAfterPermission.isNotEmpty()) showNotice(context,store.settings.value,testAfterPermission)
        if (!granted) message = tr(en,"Дозвіл на сповіщення вимкнено. Його можна змінити в налаштуваннях Android.",
            "Notifications are disabled. You can change this in Android settings.")
        testAfterPermission = ""
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            try {
                importSound(context,uri,customEnd)
                message = tr(en,"Власний звук збережено.","Custom sound saved.")
            } catch (error: Exception) {
                if (error is kotlinx.coroutines.CancellationException) throw error
                message = tr(en,"Не вдалося імпортувати звук. Потрібен MP3, WAV або OGG до 8 МБ і 30 секунд.",
                    "Could not import audio. Select MP3, WAV or OGG up to 8 MB and 30 seconds.")
            }
        }
    }
    fun preview(sound: String) {
        player?.release()
        player = null
        val uri = soundUri(context,sound) ?: return
        val next = MediaPlayer()
        try {
            next.setDataSource(context,uri)
            next.setVolume(settings.previewVolume,settings.previewVolume)
            next.setOnPreparedListener { if (player == it) it.start() }
            next.setOnCompletionListener { if (player == it) { it.release(); player = null } }
            player = next
            next.prepareAsync()
        } catch (_: Exception) {
            next.release()
            player = null
            message = tr(en,"Не вдалося відтворити звук.","Could not play the sound.")
        }
    }
    fun test(kind: String) {
        if (permitted(context)) showNotice(context,settings,kind)
        else if (Build.VERSION.SDK_INT >= 33) {
            testAfterPermission = kind
            permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else context.startActivity(Intent(SystemSettings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(SystemSettings.EXTRA_APP_PACKAGE,context.packageName))
    }
    val regions = remember(geo) { geo.filter { it.level == 1 } }
    val areas = remember(geo,settings.oblast) { geo.filter { it.level == 2 && it.parent == settings.oblast } }
    val names = remember(geo) { geo.associateBy(Area::uid) }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=18.dp,vertical=12.dp),
        verticalArrangement=Arrangement.spacedBy(13.dp)) {
        PageHeading(tr(en,"Налаштування","Settings"))
        SettingsCard(tr(en,"Регіони й сповіщення","Regions and notifications")) {
            SettingLink(tr(en,"Основна область","Primary region"),names[settings.oblast]?.name(en).orEmpty()) { box="oblast" }
            SettingLink(tr(en,"Район","District"),names[settings.district]?.name(en) ?: tr(en,"Уся область","Entire region")) { box="district" }
            SettingLink(tr(en,"Додаткові області","Additional regions"),settings.extra.size.toString()) { box="extra" }
            SwitchLine(tr(en,"Фонові сповіщення","Background notifications"),settings.notify) { enabled ->
                store.change { it.copy(notify=enabled) }
                if (enabled && Build.VERSION.SDK_INT >= 33 && !permitted(context)) permission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
            SettingLink(tr(en,"Типи загроз для сповіщень","Threat notification types"),settings.warnings.size.toString()) { box="warnings" }
            SettingLink(tr(en,"Дозвіл Android","Android permission"),
                if(permitted(context)) tr(en,"Увімкнено","Allowed") else tr(en,"Вимкнено","Disabled")) {
                context.startActivity(Intent(SystemSettings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(SystemSettings.EXTRA_APP_PACKAGE,context.packageName))
            }
            val status = when(firebase) {
                "ready" -> tr(en,"Firebase підключено","Firebase connected")
                "idle" -> tr(en,"Фонові сповіщення вимкнено","Background notifications are off")
                "retry" -> tr(en,"Firebase повторює підключення","Firebase reconnecting")
                "unconfigured" -> tr(en,"Firebase не налаштовано в цій збірці","Firebase is unconfigured in this build")
                else -> tr(en,"Очікуємо підключення Firebase","Waiting for Firebase connection")
            }
            Text(status,color=v.dim,style=MaterialTheme.typography.bodySmall)
        }
        SettingsCard(tr(en,"Звук і вібрація","Sound and vibration")) {
            SoundLine(tr(en,"Звук початку","Alert sound"),soundLabel(settings.startSound,en),{box="start"}) { preview(settings.startSound) }
            SoundLine(tr(en,"Звук відбою","All-clear sound"),soundLabel(settings.endSound,en),{box="end"}) { preview(settings.endSound) }
            SwitchLine(tr(en,"Вібрація","Vibration"),settings.vibration) { enabled -> store.change { it.copy(vibration=enabled) } }
            DetailLine(tr(en,"Гучність прослуховування","Preview volume"),"${(settings.previewVolume*100).roundToInt()}%")
            Slider(settings.previewVolume,onValueChange = { volume -> store.change { it.copy(previewVolume=volume) } })
            SettingLink(tr(en,"Гучність сповіщень Android","Android notification volume"),"") {
                if (runCatching { context.startActivity(Intent(SystemSettings.ACTION_SOUND_SETTINGS)) }.isFailure) {
                    context.getSystemService(AudioManager::class.java).adjustStreamVolume(AudioManager.STREAM_NOTIFICATION,
                        AudioManager.ADJUST_SAME,AudioManager.FLAG_SHOW_UI)
                }
            }
            SettingLink(tr(en,"Тестове сповіщення","Test notification"),"") { box="test" }
        }
        SettingsCard(tr(en,"Оформлення й мова","Appearance and language")) {
            SettingLink(tr(en,"Тема","Theme"),themeName(settings.theme,en)) { box="theme" }
            SettingLink(tr(en,"Мова","Language"),languageName(settings.lang,en)) { box="lang" }
            DetailLine(tr(en,"Інтенсивність скла","Glass intensity"),"${(settings.glass*100).roundToInt()}%")
            Slider(settings.glass,onValueChange = { glass -> store.change { it.copy(glass=glass) } })
            SwitchLine(tr(en,"Анімації","Animations"),settings.motion) { enabled -> store.change { it.copy(motion=enabled) } }
            SwitchLine(tr(en,"Енергозбереження","Battery saver"),settings.saver) { enabled -> store.change { it.copy(saver=enabled) } }
        }
        SettingsCard(tr(en,"Дані й оновлення","Data and updates")) {
            SettingLink(tr(en,"Історія та статистика","History and statistics"),"") { box="history" }
            SettingLink(tr(en,"Перевірити оновлення","Check for updates"),BuildConfig.VERSION_NAME) { box="release" }
            SettingLink(tr(en,"Стан сервера","Server status"),linkState(network,connection,live,en)) { box="server" }
            SettingLink(tr(en,"Джерела даних","Data sources"),"") { box="sources" }
            SettingLink(tr(en,"Політика конфіденційності","Privacy policy"),"") { box="privacy" }
        }
    }

    when (box) {
        "oblast" -> RegionPicker(regions,settings.oblast,{box=""}) { region ->
            store.change { it.copy(oblast=region.uid,district=0,extra=it.extra-region.uid) }
            box=""
        }
        "district" -> RegionPicker(areas,settings.district,{box=""},reset={
            store.change { it.copy(district=0) }; box=""
        }) { area ->
            store.change { it.copy(district=area.uid) }; box=""
        }
        "extra" -> AlertDialog(onDismissRequest={box=""},title={Text(tr(en,"Додаткові області","Additional regions"))},text={
            LazyColumn(Modifier.heightIn(max=440.dp)) {
                items(regions.filter { it.uid != settings.oblast }.sortedBy { it.name(en) },key={it.uid}) { area ->
                    SwitchLine(area.name(en),area.uid in settings.extra) { enabled ->
                        store.change { it.copy(extra=if(enabled) it.extra+area.uid else it.extra-area.uid) }
                    }
                }
            }
        },confirmButton={Done {box=""}})
        "warnings" -> AlertDialog(onDismissRequest={box=""},title={Text(tr(en,"Сповіщення про загрози","Threat notifications"))},text={
            Column(Modifier.heightIn(max=440.dp).verticalScroll(rememberScrollState())) {
                threatKinds.forEach { type -> SwitchLine(threatName(type,en),type in settings.warnings) { enabled ->
                    store.change { it.copy(warnings=if(enabled) it.warnings+type else it.warnings-type) }
                } }
            }
        },confirmButton={Done {box=""}})
        "start","end" -> {
            val end = box=="end"
            val options = builtinSounds.keys.toList() + listOf("silent","import")
            val current = if (end) settings.endSound else settings.startSound
            ChoiceDialog(tr(en,"Вибір звуку","Choose sound"),options,current,{box=""}, {
                if(it=="import") tr(en,"Вибрати MP3, WAV або OGG","Choose MP3, WAV or OGG") else soundLabel(it,en)
            }) { value ->
                box=""
                if (value == "import") {
                    customEnd=end
                    picker.launch(arrayOf("audio/mpeg","audio/wav","audio/x-wav","audio/ogg","application/ogg","audio/*"))
                } else store.change { if(end) it.copy(endSound=value) else it.copy(startSound=value) }
            }
        }
        "theme" -> ChoiceDialog(tr(en,"Тема","Theme"),listOf("system","dark","light"),settings.theme,{box=""},{themeName(it,en)}) { value ->
            store.change { it.copy(theme=value) }; box=""
        }
        "lang" -> ChoiceDialog(tr(en,"Мова","Language"),listOf("system","uk","en"),settings.lang,{box=""},{languageName(it,en)}) { value ->
            store.change { it.copy(lang=value) }; box=""
        }
        "test" -> ChoiceDialog(tr(en,"Тест сповіщень","Notification test"),listOf("test_start","test_end"),"",{box=""}, {
            if(it=="test_start") tr(en,"Початок тривоги","Air raid alert") else tr(en,"Відбій","All-clear")
        }) { value -> box=""; test(value) }
        "history" -> HistoryDialog(geo,settings,snapshot.pressure,{box=""})
        "release" -> UpdatesDialog {box=""}
        "server" -> ServerDialog(connection,network,live,snapshot,{box=""})
        "sources" -> AlertDialog(onDismissRequest={box=""},title={Text(tr(en,"Джерела даних","Data sources"))},text={
            Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Text(tr(en,"Alerts.in.ua надає статуси тривог та категорії публічних попереджень. Межі України й адміністративних одиниць — OCHA Ukraine / ДНВП «Картографія», COD-AB v05, CC BY 3.0 IGO. Геометрію спрощено.",
                    "Alerts.in.ua provides alert status and public warning categories. Ukraine and administrative boundaries — OCHA Ukraine / Kartographia, COD-AB v05, CC BY 3.0 IGO. Geometry simplified."))
                TextButton(onClick={ openLink(context,"https://alerts.in.ua/") }) { Text("Alerts.in.ua") }
                TextButton(onClick={ openLink(context,"https://data.humdata.org/dataset/cod-ab-ukr") }) { Text("OCHA / HDX") }
            }
        },confirmButton={Done {box=""}})
        "privacy" -> AlertDialog(onDismissRequest={box=""},title={Text(tr(en,"Політика конфіденційності","Privacy policy"))},text={
            Column(Modifier.heightIn(max=440.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Text(tr(en,"Застосунок працює без облікового запису, реклами та дозволу на геолокацію. Налаштування, вибір регіонів, кеш і вибрані звуки зберігаються на телефоні.",
                    "The app requires no account, displays no ads and requests no location permission. Settings, region selections, caches and imported sounds are stored on the phone."))
                Text(tr(en,"Firebase Cloud Messaging використовує ідентифікатор встановлення та теми підписок. Служба Cloudflare обробляє мережеві запити й IP-адреси для обмеження частоти. GitHub отримує запит під час перевірки та завантаження оновлень.",
                    "Firebase Cloud Messaging uses an installation identifier and subscribed topics. Cloudflare processes requests and IP addresses for rate limiting. GitHub receives requests when checking and downloading updates."))
                Text(tr(en,"Історія D1 містить часові позначки публічних тривог. Дані застосунку можна видалити в налаштуваннях Android. Права на доставку сповіщень можна відкликати там само.",
                    "D1 stores timestamps of public alerts. You can clear app data and revoke notification permission in Android settings."))
            }
        },confirmButton={Done {box=""}})
    }
    if(message.isNotEmpty()) AlertDialog(onDismissRequest={message=""},text={Text(message)},confirmButton={Done {message=""}})
}

private fun openLink(context: Context, url: String) {
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(url))) }
}
private fun themeName(value: String,en: Boolean) = when(value) {
    "dark" -> tr(en,"Темна","Dark")
    "light" -> tr(en,"Світла","Light")
    else -> tr(en,"Системна","System")
}
private fun languageName(value: String,en: Boolean) = when(value) {
    "uk" -> "Українська"
    "en" -> "English"
    else -> tr(en,"Автоматично","Automatic")
}

@Composable
private fun SettingsCard(title: String,content: @Composable ColumnScope.() -> Unit) {
    Glass(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(15.dp),verticalArrangement=Arrangement.spacedBy(5.dp)) {
            Text(title,color=LocalVisuals.current.ink,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleMedium)
            content()
        }
    }
}

@Composable
private fun SettingLink(title: String,value: String,onClick: () -> Unit) {
    val v = LocalVisuals.current
    Row(Modifier.fillMaxWidth().heightIn(min=41.dp).clickable(onClick=onClick).padding(vertical=5.dp),
        horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically) {
        Text(title,color=v.ink,modifier=Modifier.weight(1f),style=MaterialTheme.typography.bodyMedium)
        if(value.isNotEmpty()) Text(value,color=v.dim,modifier=Modifier.widthIn(max=145.dp),style=MaterialTheme.typography.bodySmall)
        Text("›",color=v.blue,style=MaterialTheme.typography.titleLarge)
    }
}

@Composable
private fun SoundLine(text: String,sound: String,choose: () -> Unit, preview: () -> Unit) {
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) { SettingLink(text,sound,choose) }
        TextButton(onClick=preview) { Text(tr(LocalVisuals.current.en,"Слухати","Play")) }
    }
}

@Composable
fun SwitchLine(text: String,checked: Boolean,action: (Boolean) -> Unit) {
    val v = LocalVisuals.current
    Row(Modifier.fillMaxWidth().heightIn(min=48.dp),verticalAlignment=Alignment.CenterVertically,
        horizontalArrangement=Arrangement.spacedBy(12.dp)) {
        Text(text,modifier=Modifier.weight(1f),color=v.ink,style=MaterialTheme.typography.bodyMedium)
        Switch(checked,action)
    }
}

@Composable
private fun Done(onClick: () -> Unit) {
    TextButton(onClick=onClick) { Text(tr(LocalVisuals.current.en,"Готово","Done")) }
}

@Composable
private fun ChoiceDialog(title: String, options: List<String>,selected: String,dismiss: () -> Unit,
    label: (String) -> String,onChoose: (String) -> Unit) {
    AlertDialog(onDismissRequest=dismiss,title={Text(title)},text={Column {
        options.forEach { id ->
            Row(Modifier.fillMaxWidth().heightIn(min=47.dp).clickable{onChoose(id)},verticalAlignment=Alignment.CenterVertically) {
                Text(label(id),Modifier.weight(1f))
                if(id==selected) Icon(Icons.Default.Check,null,tint=LocalVisuals.current.blue)
            }
        }
    }},confirmButton={Done(dismiss)})
}

@Composable
fun RegionPicker(areas: List<Area>,uid: Int,dismiss: () -> Unit,reset: (() -> Unit)? = null,onChoose: (Area) -> Unit) {
    val v=LocalVisuals.current
    var query by remember { mutableStateOf("") }
    val found=remember(areas,query,v.en) {areas.filter{it.name(v.en).contains(query.trim(),ignoreCase=true) ||
        it.name(!v.en).contains(query.trim(),ignoreCase=true)}.sortedBy{it.name(v.en)}}
    AlertDialog(onDismissRequest=dismiss,title={Text(tr(v.en,"Вибір регіону","Choose a region"))},text={
        Column(verticalArrangement=Arrangement.spacedBy(6.dp)) {
            OutlinedTextField(query,{query=it},label={Text(tr(v.en,"Пошук","Search"))},singleLine=true)
            if(reset!=null) TextButton(onClick=reset){Text(tr(v.en,"Уся область","Entire region"))}
            LazyColumn(Modifier.heightIn(max=350.dp)) {
                items(found,key={it.uid}) { area ->
                    Row(Modifier.fillMaxWidth().heightIn(min=48.dp).clickable{onChoose(area)},verticalAlignment=Alignment.CenterVertically) {
                        Text(area.name(v.en),Modifier.weight(1f))
                        if(uid==area.uid) Icon(Icons.Default.Check,null,tint=v.blue)
                    }
                }
            }
            if(found.isEmpty()) Text(tr(v.en,"Регіонів не знайдено","No matching regions"))
        }
    },confirmButton={Done(dismiss)})
}

@Composable
private fun ServerDialog(connection: Connection,network: Boolean,live: Boolean,snapshot: Snapshot,dismiss: () -> Unit) {
    val store=LocalContext.current.store
    val v=LocalVisuals.current
    val scope=rememberCoroutineScope()
    AlertDialog(onDismissRequest=dismiss,title={Text(tr(v.en,"Стан сервера","Server status"))},text={
        Column(verticalArrangement=Arrangement.spacedBy(10.dp)) {
            Text(linkState(network,connection,live,v.en))
            if(snapshot.pressure) Text(tr(v.en,"Високе навантаження. Статистику відкладено.","High load. Statistics are deferred."))
            DetailLine(tr(v.en,"Остання перевірка","Last source check"),dateTime(snapshot.stamp,v.en))
            if (store.endpoint.isNotBlank()) DetailLine(tr(v.en,"Адреса сервера","Server address"),store.endpoint)
        }
    },confirmButton={TextButton(enabled=isHttps(store.endpoint),onClick={
        scope.launch { store.refresh(force=true) }
    }) { Text(tr(v.en,"Перевірити","Check")) }},dismissButton={Done(dismiss)})
}

@Composable
private fun HistoryDialog(geo: List<Area>,settings: Settings,pressure: Boolean,dismiss: () -> Unit) {
    val v=LocalVisuals.current
    val store=LocalContext.current.store
    var uid by remember { mutableIntStateOf(settings.primary.takeIf { it>0 } ?: settings.oblast) }
    var days by remember { mutableIntStateOf(7) }
    var retry by remember { mutableIntStateOf(0) }
    var select by remember { mutableStateOf(false) }
    var value by remember { mutableStateOf<History?>(null) }
    var state by remember { mutableStateOf("") }
    LaunchedEffect(uid,retry,pressure) {
        value=store.cachedHistory(uid)
        if(pressure) { state="pressure"; return@LaunchedEffect }
        state="loading"
        try {
            value=store.history(uid,force=retry>0)
            state="ready"
        } catch (error: Exception) {
            if(error is kotlinx.coroutines.CancellationException) throw error
            state="offline"
        }
    }
    val currentDay=Instant.now().atZone(kyiv).toLocalDate()
    val from=currentDay.minusDays(days.toLong()-1)
    val start=from.atStartOfDay(kyiv).toInstant().toEpochMilli()
    val past=value?.rows.orEmpty().filter{it.end>=start}
    val times=past.map { (it.end-it.start).coerceAtLeast(0) }
    val grouped=past.groupingBy{Instant.ofEpochMilli(it.end).atZone(kyiv).toLocalDate()}.eachCount()
    val chart=(0 until days).map{grouped[from.plusDays(it.toLong())] ?: 0}
    AlertDialog(onDismissRequest=dismiss,title={Text(tr(v.en,"Історія та статистика","History and statistics"))},text={
        Column(Modifier.heightIn(max=475.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(9.dp)) {
            SettingLink(tr(v.en,"Регіон","Region"),geo.firstOrNull {it.uid==uid}?.name(v.en).orEmpty()) {select=true}
            Row(horizontalArrangement=Arrangement.spacedBy(5.dp)) {
                listOf(1 to tr(v.en,"День","Day"),7 to tr(v.en,"Тиждень","Week"),30 to tr(v.en,"Місяць","Month")).forEach { (count,label) ->
                    FilterChip(selected=days==count,onClick={days=count},label={Text(label)})
                }
            }
            when(state) {
                "loading" -> LinearProgressIndicator(Modifier.fillMaxWidth())
                "offline" -> Text(tr(v.en,"Історія ще не доступна або не оновилася.","History is unavailable or could not be refreshed."))
                "pressure" -> Text(tr(v.en,"Статистику тимчасово відкладено.","Statistics are temporarily deferred."))
            }
            if(value!=null) {
                DetailLine(tr(v.en,"Оновлено","Updated"),dateTime(value?.updated ?: 0,v.en))
                DetailLine(tr(v.en,"Завершені тривоги","Completed alerts"),past.size.toString())
                DetailLine(tr(v.en,"Загальна тривалість","Total duration"),elapsed(times.sum()))
                DetailLine(tr(v.en,"Найдовша","Longest"),times.maxOrNull()?.let(::elapsed) ?: "—")
                DetailLine(tr(v.en,"Середня","Average"),if(times.isEmpty()) "—" else elapsed(times.sum()/times.size))
                Canvas(Modifier.fillMaxWidth().height(78.dp)) {
                    val unit=size.width/chart.size
                    val max=(chart.maxOrNull() ?: 0).coerceAtLeast(1)
                    chart.forEachIndexed { i,count ->
                        val height=(size.height-6)*count/max
                        drawRoundRect(v.blue.copy(alpha=if(count==0) .16f else .85f),Offset(unit*i+unit*.12f,size.height-height-3),
                            Size(unit*.76f,height+3),CornerRadius(3.dp.toPx()))
                    }
                }
                past.take(70).forEach { episode ->
                    HorizontalDivider(color=v.dim.copy(alpha=.2f))
                    DetailLine(dateTime(episode.start,v.en)+" – "+dateTime(episode.end,v.en),elapsed(episode.end-episode.start))
                }
            }
        }
    },confirmButton={Done(dismiss)},dismissButton={
        TextButton(enabled=!pressure && state!="loading",onClick={retry++}) {Text(tr(v.en,"Оновити","Refresh"))}
    })
    if(select) RegionPicker(geo.filter{it.uid>0},uid,{select=false}) {uid=it.uid;retry=0;select=false}
}

@Composable
internal fun UpdatesDialog(initial: Release? = null, dismiss: () -> Unit) {
    val appName = stringResource(R.string.app_name)
    val v=LocalVisuals.current
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var state by remember(initial) { mutableStateOf(if (initial == null) "loading" else "new") }
    var release by remember(initial) { mutableStateOf(initial) }
    var file by remember { mutableStateOf<File?>(null) }
    var progress by remember { mutableIntStateOf(0) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(initial, attempt) {
        if(initial != null) return@LaunchedEffect
        if(BuildConfig.UPDATES_URL.isBlank()) {state="unconfigured";return@LaunchedEffect}
        state="loading"
        try {
            release=findRelease()
            state=if(release==null) "current" else "new"
        } catch(error: Exception) {
            if(error is kotlinx.coroutines.CancellationException) throw error
            state="failed"
        }
    }
    AlertDialog(onDismissRequest=dismiss,title={Text(tr(v.en,"Оновлення застосунку","App updates"))},text={
        Column(Modifier.heightIn(max=400.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(11.dp)) {
            DetailLine(tr(v.en,"Встановлена версія","Installed version"),BuildConfig.VERSION_NAME)
            when(state) {
                "unconfigured" -> Text(tr(v.en,"У цій збірці джерело оновлень не налаштовано.","The update source is unconfigured in this build."))
                "loading" -> LinearProgressIndicator(Modifier.fillMaxWidth())
                "current" -> Text(tr(v.en,"У вас найновіша версія.","You have the latest version."))
                "failed" -> Text(tr(v.en,"Не вдалося перевірити оновлення.","Could not check for updates."))
                "downloadFailed" -> Text(tr(v.en,"Не вдалося завантажити або перевірити підпис APK.","Could not download the APK or verify its signature."))
                "installPermission" -> Text(tr(v.en,"Дозвольте встановлення для «$appName» в Android і натисніть «Встановити» ще раз.",
                    "Allow installs from $appName in Android, then tap Install again."))
            }
            release?.let {
                Text(tr(v.en,"Доступна версія ","Available version ")+it.version)
            }
            if(state=="downloading") {
                LinearProgressIndicator(progress={progress/100f},modifier=Modifier.fillMaxWidth())
                Text("$progress%")
            }
        }
    },confirmButton={
        val available=release
        if(file!=null) TextButton(onClick={
            try {
                if (!installUpdate(context,requireNotNull(file))) state="installPermission"
            } catch (_: Exception) { state="downloadFailed" }
        }) {Text(tr(v.en,"Встановити","Install"))}
        else if(available!=null) TextButton(enabled=state!="downloading",onClick={
            scope.launch {
                state="downloading"
                try {
                    file=fetchUpdate(context,available){progress=it}
                    state="downloaded"
                } catch(error: Exception) {
                    if(error is kotlinx.coroutines.CancellationException) throw error
                    state="downloadFailed"
                }
            }
        }) {Text(tr(v.en,"Завантажити","Download"))}
        else if(state=="failed") TextButton(onClick={attempt++}) {Text(tr(v.en,"Спробувати ще раз","Try again"))}
        else Done(dismiss)
    },dismissButton={
        if(release!=null) TextButton(onClick=dismiss) {Text(tr(v.en,"Оновити пізніше","Update later"))}
        else if(state=="failed") Done(dismiss)
    })
}
