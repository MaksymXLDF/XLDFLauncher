package ua.xldf.tryvoga

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.random.Random

class MainActivity : ComponentActivity() {
    private val requested = MutableStateFlow(0)
    private val connected = MutableStateFlow(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        requested.value = intent?.getIntExtra("uid", 0) ?: 0
        TopicSync.enqueue(this)
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch {
                    network().distinctUntilChanged().collectLatest { online ->
                        connected.value = online
                        if (online && !store.refresh(force = true) && isHttps(store.endpoint)) {
                            // The immediate foreground request may have started while the network was coming up.
                            delay(maxOf(4_000L, store.connection.value.retry - System.currentTimeMillis()))
                            store.refresh()
                        }
                    }
                }
                launch {
                    store.refresh(force = true)
                    if (!isHttps(store.endpoint)) return@launch
                    store.settings.map { it.primary to it.saver }.distinctUntilChanged().collectLatest { (primary, saver) ->
                        while (true) {
                            val snapshot = store.snapshot.value
                            val active = snapshot.states[primary]?.code in setOf("R", "P", "Y")
                            val seconds = when {
                                snapshot.pressure -> 125
                                saver -> 110
                                active -> 45
                                else -> 75
                            }
                            val now = System.currentTimeMillis()
                            val sleep = maxOf(
                                (seconds + Random.nextLong(0, 11)) * 1000,
                                store.connection.value.retry - now,
                            )
                            delay(sleep)
                            if (connected.value) store.refresh()
                        }
                    }
                }
                launch {
                    store.pendingNotice.collectLatest { stamp ->
                        if (stamp > store.snapshot.value.stamp && connected.value) {
                            store.refresh(force = true)
                            if (store.snapshot.value.stamp < stamp) {
                                delay(16_000)
                                store.refresh(force = true)
                            }
                        }
                    }
                }
            }
        }
        setContent {
            val network by connected.collectAsState()
            val selected by requested.collectAsState()
            TryvogaScreen(network, selected, lifecycle) { requested.value = 0 }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        requested.value = intent.getIntExtra("uid", 0)
    }

    private fun network() = callbackFlow {
        val manager = getSystemService(ConnectivityManager::class.java)
        fun report() {
            val caps = manager.getNetworkCapabilities(manager.activeNetwork)
            trySend(caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true)
        }
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = report()
            override fun onLost(network: Network) = report()
            override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) = report()
        }
        manager.registerDefaultNetworkCallback(callback)
        report()
        awaitClose { manager.unregisterNetworkCallback(callback) }
    }
}

internal data class Visuals(val dark: Boolean, val glass: Float, val motion: Boolean, val en: Boolean) {
    val ink get() = if (dark) Color(0xffeff5ff) else Color(0xff122440)
    val dim get() = if (dark) Color(0xffa5b7d4) else Color(0xff425879)
    val blue get() = if (dark) Color(0xff8dbbff) else Color(0xff235bb8)
    val surface get() = if (dark) Color(0xff203452) else Color(0xfff9fbff)
}
internal val LocalVisuals = staticCompositionLocalOf { Visuals(true, .85f, true, false) }

private enum class Tab(val uk: String, val en: String, val icon: ImageVector) {
    Alert("Тривога","Alert",Icons.Default.Warning),
    Map("Мапа","Map",Icons.Default.LocationOn),
    Settings("Налаштування","Settings",Icons.Default.Settings),
}

@Composable
fun TryvogaScreen(network: Boolean, requested: Int, lifecycle: Lifecycle, handled: () -> Unit) {
    val context = LocalContext.current
    val store = context.store
    val settings by store.settings.collectAsState()
    val snapshot by store.snapshot.collectAsState()
    val connection by store.connection.collectAsState()
    val pending by store.pendingNotice.collectAsState()
    val systemDark = androidx.compose.foundation.isSystemInDarkTheme()
    val low = remember { context.getSystemService(android.app.ActivityManager::class.java).isLowRamDevice }
    val visuals = Visuals(
        settings.theme == "dark" || settings.theme == "system" && systemDark,
        if (settings.saver || low) settings.glass.coerceAtMost(.25f) else settings.glass,
        settings.motion && !settings.saver, settings.english,
    )
    var tab by remember { mutableStateOf(Tab.Alert) }
    var focused by remember { mutableIntStateOf(0) }
    var offeredRelease by remember { mutableStateOf<Release?>(null) }
    var showRelease by remember { mutableStateOf(false) }
    var updatesChecked by remember { mutableStateOf(false) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val geo by produceState<List<Area>>(emptyList()) {
        value = withContext(Dispatchers.IO) { Geography.load(context) }
    }
    LaunchedEffect(snapshot.stamp, tab, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                now = System.currentTimeMillis()
                delay(if (tab == Tab.Alert && snapshot.fresh(now)) 1000 else 5000)
            }
        }
    }
    LaunchedEffect(network) {
        if (!network || updatesChecked || BuildConfig.UPDATES_URL.isBlank()) return@LaunchedEffect
        try {
            offeredRelease = findRelease()
            updatesChecked = true
        } catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) throw error
        }
    }
    LaunchedEffect(requested) {
        if (requested != 0) {
            focused = requested
            tab = Tab.Alert
            handled()
        }
    }
    val live = network && connection.state == "online" && snapshot.fresh(now) && snapshot.stamp >= pending
    val scope = rememberCoroutineScope()
    val refresh: () -> Unit = { scope.launch { store.refresh(force = true) } }
    CompositionLocalProvider(LocalVisuals provides visuals) {
        val scheme = if (visuals.dark) darkColorScheme(primary = visuals.blue, onSurface = visuals.ink,
            surface = Color(0xff192a42), surfaceContainer = Color(0xff192a42))
            else lightColorScheme(primary = visuals.blue, onSurface = visuals.ink,
                surface = Color(0xfff6f9ff), surfaceContainer = Color(0xfff0f5ff))
        MaterialTheme(colorScheme = scheme) {
            Box(Modifier.fillMaxSize()) {
                Atmosphere()
                Column(Modifier.widthIn(max = 920.dp).fillMaxSize()
                    .windowInsetsPadding(WindowInsets.safeDrawing).align(Alignment.TopCenter)) {
                    AnimatedContent(
                        targetState = tab, modifier = Modifier.weight(1f).fillMaxWidth(),
                        transitionSpec = {
                            val duration = if (visuals.motion) 220 else 0
                            fadeIn(tween(duration)) togetherWith fadeOut(tween(duration))
                        },
                        label = "tab",
                    ) { page ->
                        when (page) {
                            Tab.Alert -> AlertScreen(
                                settings, snapshot, geo.firstOrNull { it.uid == (focused.takeIf { x -> x != 0 } ?: settings.primary) },
                                focused, live, network, connection, now, refresh, { tab = Tab.Settings }, { focused = 0 },
                            )
                            Tab.Map -> MapScreen(geo, settings, snapshot, live, now, refresh)
                            Tab.Settings -> SettingsScreen(geo, settings, snapshot, live, connection, network)
                        }
                    }
                    offeredRelease?.let { release ->
                        Glass(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), radius = 16) {
                            Column(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp)) {
                                Text(tr(visuals.en,"Доступна версія ","Version available ") + release.version,
                                    style = MaterialTheme.typography.titleSmall, color = visuals.ink)
                                Row(Modifier.align(Alignment.End), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    TextButton(onClick = { offeredRelease = null }) { Text(tr(visuals.en,"Пізніше","Later")) }
                                    Button(onClick = { showRelease = true }) { Text(tr(visuals.en,"Оновити","Update")) }
                                }
                            }
                        }
                    }
                    NavigationTray(tab) { tab = it }
                    if (showRelease) UpdatesDialog(offeredRelease) { showRelease = false }
                }
            }
        }
    }
}

@Composable
private fun Atmosphere() {
    val v = LocalVisuals.current
    val base = if (v.dark) listOf(Color(0xff101c33), Color(0xff091326), Color(0xff111d32))
        else listOf(Color(0xffe6efff), Color(0xfff0f6ff), Color(0xffdeeafa))
    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(base)))
    if (v.glass > .28f) {
        Canvas(Modifier.fillMaxSize().blur((18f + v.glass * 23f).dp)) {
            drawCircle(Brush.radialGradient(listOf(Color(0xff3679e5).copy(alpha = if (v.dark) .25f else .28f), Color.Transparent),
                center = Offset(size.width * .05f, size.height * .20f), radius = size.width * .9f),
                center = Offset(size.width * .05f, size.height * .20f), radius = size.width * .9f)
            drawCircle(Brush.radialGradient(listOf(Color(0xff6f61cf).copy(alpha = if (v.dark) .21f else .17f), Color.Transparent),
                center = Offset(size.width * .95f, size.height * .72f), radius = size.width * .8f),
                center = Offset(size.width * .95f, size.height * .72f), radius = size.width * .8f)
        }
    }
}

@Composable
internal fun Glass(
    modifier: Modifier = Modifier,
    tint: Color = Color.Unspecified,
    radius: Int = 26,
    content: @Composable BoxScope.() -> Unit,
) {
    val v = LocalVisuals.current
    val shape = RoundedCornerShape(radius.dp)
    val surface = if (tint == Color.Unspecified) v.surface else tint
    val top = lerp(surface, Color.White, if (v.dark) .04f else .29f)
    val al = if (v.dark) .97f - .38f * v.glass else .99f - .25f * v.glass
    val stroke = if (v.dark) Color(0xffc1d8ff) else Color.White
    Box(
        modifier.clip(shape)
            .background(Brush.verticalGradient(listOf(top.copy(alpha = al), surface.copy(alpha = al * .85f))))
            .border(1.dp, Brush.linearGradient(listOf(stroke.copy(alpha = if (v.dark) .27f else .9f),
                stroke.copy(alpha = .08f), stroke.copy(alpha = .31f))), shape),
        content = content,
    )
}

@Composable
private fun NavigationTray(tab: Tab, onTab: (Tab) -> Unit) {
    val v = LocalVisuals.current
    HorizontalDivider(color = v.dim.copy(alpha = .24f))
    NavigationBar(containerColor = v.surface, tonalElevation = 0.dp, windowInsets = WindowInsets(0,0,0,0)) {
        Tab.entries.forEach { item ->
            NavigationBarItem(
                selected = item == tab,
                onClick = { onTab(item) },
                icon = { Icon(item.icon, null) },
                label = { Text(tr(v.en,item.uk,item.en), maxLines = 1) },
                colors = NavigationBarItemDefaults.colors(
                    indicatorColor = v.blue.copy(alpha = .17f),
                    selectedIconColor = v.blue, selectedTextColor = v.ink,
                    unselectedIconColor = v.dim, unselectedTextColor = v.dim,
                ),
            )
        }
    }
}

@Composable
internal fun PageHeading(title: String, detail: String? = null, action: @Composable (() -> Unit)? = null) {
    val v = LocalVisuals.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, color = v.ink, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
            if (detail != null) Text(detail, color = v.dim, style = MaterialTheme.typography.bodyMedium)
        }
        action?.invoke()
    }
}

@Composable
internal fun RoundAction(icon: ImageVector, label: String, onClick: () -> Unit) {
    Glass(Modifier.size(46.dp), radius = 17) {
        IconButton(onClick = onClick, modifier = Modifier.fillMaxSize()) {
            Icon(icon, label, tint = LocalVisuals.current.blue, modifier = Modifier.size(21.dp))
        }
    }
}

internal fun statusColor(code: String, dark: Boolean): Color = when(code) {
    "R" -> if (dark) Color(0xffff8799) else Color(0xffa61531)
    "P" -> if (dark) Color(0xffffaf78) else Color(0xffa94a12)
    "Y" -> if (dark) Color(0xffffcf72) else Color(0xff8d5800)
    "N" -> if (dark) Color(0xff83e0bb) else Color(0xff16684e)
    else -> if (dark) Color(0xffb8c6dd) else Color(0xff536681)
}

internal fun clearLabel(state: Alert, en: Boolean) = if (state.clearConfirmed) tr(en,"Останній відбій за даними джерела","Last confirmed all-clear")
    else tr(en,"Останній зафіксований відбій","Last observed all-clear")

internal fun statusText(code: String, en: Boolean) = when(code) {
    "R" -> tr(en,"Повітряна тривога!","Air raid alert!")
    "P" -> tr(en,"Часткова тривога","Partial air raid alert")
    "Y" -> tr(en,"Попередня загроза","Preliminary threat")
    "N" -> tr(en,"Тривога відсутня","No air raid alert")
    else -> tr(en,"Статус невідомий","Status unknown")
}

internal fun linkState(network: Boolean, connection: Connection, live: Boolean, en: Boolean) = when {
    connection.state == "unconfigured" -> tr(en,"Сервер не налаштовано","Server is not configured")
    !network -> tr(en,"Немає інтернет-з’єднання","Internet unavailable")
    connection.state == "offline" -> tr(en,"Сервер недоступний","Server unavailable")
    live -> tr(en,"Дані актуальні","Status is current")
    connection.state == "online" -> tr(en,"Джерело тимчасово недоступне або дані застарілі","Source unavailable or data expired")
    else -> tr(en,"Підключення до сервера","Connecting to server")
}

@Composable
private fun AlertScreen(settings: Settings, snapshot: Snapshot, area: Area?, focused: Int, live: Boolean,
    network: Boolean, connection: Connection, now: Long, refresh: () -> Unit, openSettings: () -> Unit, reset: () -> Unit) {
    val v = LocalVisuals.current
    val uid = area?.uid ?: focused.takeIf { it != 0 } ?: settings.primary
    val state = snapshot.code(uid, area?.parent ?: settings.oblast, live)
    val tone = statusColor(state.code,v.dark)
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 15.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)) {
        PageHeading(stringResource(R.string.app_name)) {
            RoundAction(Icons.Default.Refresh,tr(v.en,"Оновити статус","Refresh status"),refresh)
        }
        Glass(Modifier.fillMaxWidth()) {
            Row(Modifier.fillMaxWidth().clickable(onClick = if (focused == 0) openSettings else reset).padding(15.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(Icons.Default.LocationOn,null,tint = v.blue,modifier = Modifier.size(23.dp))
                Column(Modifier.weight(1f)) {
                    Text(tr(v.en,"ВИБРАНИЙ РЕГІОН","SELECTED REGION"), color = v.dim, fontSize = 10.sp, letterSpacing = 1.2.sp)
                    Text(area?.name(v.en) ?: "—", color = v.ink, fontWeight = FontWeight.SemiBold)
                }
                Text(if (focused == 0) tr(v.en,"Змінити","Change") else tr(v.en,"До мого","My area"),color = v.blue, fontSize = 13.sp)
            }
        }
        val hero = lerp(v.surface, tone, if (v.dark) .25f else .19f)
        Glass(Modifier.fillMaxWidth(), tint = hero, radius = 22) {
            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    StatusEmblem(state.code, tone)
                    Column(Modifier.weight(1f)) {
                        Text(statusText(state.code,v.en), color = tone,
                            style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        if (state.code in listOf("R","P","Y") && state.started > 0) {
                            Text(elapsed(now-state.started), fontFamily = FontFamily.Monospace, color = v.ink,
                                fontWeight = FontWeight.Medium, fontSize = 24.sp)
                        }
                    }
                }
                val message = when (state.code) {
                    "R" -> tr(v.en,"Негайно пройдіть до найближчого укриття.","Go to your nearest shelter immediately.")
                    "P" -> tr(v.en,"Перевірте свій район. Якщо у вас оголошено тривогу, пройдіть в укриття.","Check your district. Go to shelter if an alert is active there.")
                    "Y" -> tr(v.en,"Стежте за офіційними повідомленнями.","Follow official announcements.")
                    "N" -> tr(v.en,"За актуальними даними джерела.","According to the latest source data.")
                    else -> tr(v.en,"Актуального підтвердження немає. Стежте за офіційними повідомленнями.","Current status is unconfirmed. Follow official announcements.")
                }
                Text(message, color = v.ink, style = MaterialTheme.typography.bodyMedium)
            }
        }
        Glass(Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                DetailLine(tr(v.en,"Початок тривоги","Alert started"),dateTime(state.started,v.en))
                DetailLine(clearLabel(state, v.en), dateTime(state.clear,v.en))
                DetailLine(tr(v.en,"Остання перевірка джерела","Last source check"),dateTime(snapshot.stamp,v.en))
                HorizontalDivider(color = v.dim.copy(alpha = .2f))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(Modifier.size(8.dp).background(if (live) statusColor("N",v.dark) else statusColor("Y",v.dark),CircleShape))
                    Text(linkState(network,connection,live,v.en),color = v.dim,style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
        if (snapshot.pressure) Text(tr(v.en,"Високе навантаження. Можливі затримки оновлень.","High load. Updates may be delayed."),color = statusColor("Y",v.dark))
        Row(Modifier.padding(horizontal = 5.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Default.Info,null,tint=v.dim,modifier=Modifier.size(16.dp))
            Text(tr(v.en,"Додаткове джерело інформації. Користуйтеся офіційними засобами оповіщення.",
                "Supplementary information. Use official alert systems."), color = v.dim,style=MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
internal fun DetailLine(label: String, value: String) {
    val v = LocalVisuals.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = v.dim, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        Text(value, color = v.ink, textAlign = TextAlign.End, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun StatusEmblem(code: String, tone: Color) {
    val v = LocalVisuals.current
    val pulse = if (code == "R" && v.motion) {
        val loop = androidx.compose.animation.core.rememberInfiniteTransition(label = "signal")
        loop.animateFloat(
            initialValue = .3f, targetValue = 1f,
            animationSpec = androidx.compose.animation.core.infiniteRepeatable(tween(1200), androidx.compose.animation.core.RepeatMode.Reverse),
            label = "pulse",
        )
    } else null
    Canvas(Modifier.size(62.dp)) {
        pulse?.value?.let { step -> drawCircle(tone.copy(alpha = .16f * step), size.minDimension * (.43f + step*.06f)) }
        drawCircle(Brush.radialGradient(listOf(tone.copy(alpha=.25f),tone.copy(alpha=.07f))),radius = size.minDimension*.41f)
        drawCircle(tone.copy(alpha = .51f), radius = size.minDimension*.41f, style= Stroke(1.5.dp.toPx()))
        val middle = size.width / 2
        val unit = size.width / 100
        if (code == "N") {
            val shield = Path().apply {
                moveTo(middle,27*unit); lineTo(69*unit,35*unit); lineTo(67*unit,53*unit)
                quadraticTo(64*unit,65*unit,middle,73*unit); quadraticTo(36*unit,65*unit,33*unit,53*unit)
                lineTo(31*unit,35*unit); close()
            }
            drawPath(shield,tone,style = Stroke(2.8.dp.toPx()))
            drawLine(tone,Offset(42*unit,50*unit),Offset(48*unit,56*unit),3.dp.toPx(),StrokeCap.Round)
            drawLine(tone,Offset(48*unit,56*unit),Offset(60*unit,44*unit),3.dp.toPx(),StrokeCap.Round)
        } else {
            if (code == "R" || code == "P" || code == "Y") {
                val shape = Path().apply {
                    moveTo(middle,30*unit); lineTo(72*unit,67*unit); lineTo(28*unit,67*unit); close()
                }
                drawPath(shape,tone,style=Stroke(2.8.dp.toPx(),join=androidx.compose.ui.graphics.StrokeJoin.Round))
            }
            drawLine(tone,Offset(middle,43*unit),Offset(middle,52*unit),3.dp.toPx(),StrokeCap.Round)
            drawCircle(tone,2.2.dp.toPx(),Offset(middle,60*unit))
        }
    }
}
