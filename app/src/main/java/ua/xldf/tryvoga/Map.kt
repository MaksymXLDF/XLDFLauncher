package ua.xldf.tryvoga

import android.content.Context
import android.graphics.Rect
import android.graphics.Region
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asComposePath
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import kotlin.math.roundToInt

data class AreaName(val uid: Int, val parent: Int, val uk: String, val english: String, val level: Int) {
    fun name(en: Boolean) = tr(en, uk, english)
}

data class Area(val record: AreaName, val path: Path, val hit: Region, val anchor: Offset) {
    val uid get() = record.uid
    val parent get() = record.parent
    val level get() = record.level
    fun name(en: Boolean) = record.name(en)
    fun contains(p: Offset) = hit.contains(p.x.roundToInt(), p.y.roundToInt())
}

object Geography {
    @Volatile private var cached: List<Area>? = null
    @Volatile private var names: Map<Int, AreaName>? = null

    fun summary(context: Context): Map<Int, AreaName> {
        return names ?: synchronized(this) {
            names ?: context.assets.open("regions.json").bufferedReader().use { stream ->
                val rows = JSONArray(stream.readText())
                List(rows.length()) { n ->
                    val row = rows.getJSONArray(n)
                    AreaName(row.getInt(0), row.getInt(1), row.getString(2), row.getString(3), row.getInt(4))
                }.associateBy(AreaName::uid).also { names = it }
            }
        }
    }

    fun load(context: Context): List<Area> {
        return cached ?: synchronized(this) {
            cached ?: context.assets.open("ukraine.json").bufferedReader().use { stream ->
                val rows = JSONArray(stream.readText())
                val records = summary(context)
                List(rows.length()) { n ->
                    val row = rows.getJSONArray(n)
                    val uid = row.getInt(0)
                    val rings = row.getJSONArray(5)
                    val path = android.graphics.Path().apply { fillType = android.graphics.Path.FillType.EVEN_ODD }
                    for (i in 0 until rings.length()) {
                        val ring = rings.getJSONArray(i)
                        path.moveTo(ring.getInt(0).toFloat(),ring.getInt(1).toFloat())
                        for (j in 2 until ring.length() step 2) path.lineTo(ring.getInt(j).toFloat(),ring.getInt(j+1).toFloat())
                        path.close()
                    }
                    val hit = Region()
                    hit.setPath(path,Region(Rect(-300,-300,14_000,11_000)))
                    val bounds = hit.bounds
                    val center = Offset(bounds.exactCenterX(),bounds.exactCenterY())
                    val inside = if (hit.contains(center.x.roundToInt(),center.y.roundToInt())) center else {
                        val points = sequence {
                            for (step in 1..6) {
                                for (direction in listOf(Offset(1f,0f),Offset(-1f,0f),Offset(0f,1f),Offset(0f,-1f),
                                    Offset(1f,1f),Offset(-1f,1f),Offset(1f,-1f),Offset(-1f,-1f))) {
                                    yield(center + Offset(direction.x * bounds.width()*step/13f, direction.y * bounds.height()*step/13f))
                                }
                            }
                        }
                        points.firstOrNull { hit.contains(it.x.roundToInt(),it.y.roundToInt()) } ?: center
                    }
                    Area(records.getValue(uid),path.asComposePath(),hit,inside)
                }.also { cached = it }
            }
        }
    }
}

private data class Transform(val pivot: Offset, val zoom: Float) {
    fun scale(w: Float,h: Float) = minOf(w / 14000f,h / 9100f) * zoom
    fun origin(w: Float,h: Float) = Offset(w/2,h/2) - pivot * scale(w,h)
    fun locate(point: Offset,w: Float,h: Float) = origin(w,h) + point * scale(w,h)
    fun unproject(point: Offset,w: Float,h: Float) = (point-origin(w,h))/scale(w,h)
}

private val initial = Offset(6910f,4380f)
private fun bounded(point: Offset) = Offset(point.x.coerceIn(0f,13_050f),point.y.coerceIn(900f,7850f))

@Composable
fun MapScreen(geo: List<Area>, settings: Settings, snapshot: Snapshot, live: Boolean, now: Long, refresh: () -> Unit) {
    val v = LocalVisuals.current
    val context = LocalContext.current
    var zoom by rememberSaveable { mutableFloatStateOf(1f) }
    var centerX by rememberSaveable { mutableFloatStateOf(initial.x) }
    var centerY by rememberSaveable { mutableFloatStateOf(initial.y) }
    var target by remember { mutableStateOf<Area?>(null) }
    var selected by remember { mutableStateOf<List<Warning>>(emptyList()) }
    var showWarnings by remember { mutableStateOf(false) }
    var filter by remember { mutableStateOf(false) }
    var browse by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var legend by remember { mutableStateOf(false) }
    val oblasts = remember(geo) { geo.filter { it.level == 1 } }
    val districts = remember(geo) { geo.filter { it.level == 2 } }
    val cities = remember(oblasts) { oblasts.filter { it.uid == 30 || it.uid == 31 } }
    val lookup = remember(geo) { geo.associateBy(Area::uid) }
    val fills = remember(geo, snapshot, live, v.dark) {
        geo.associate { it.uid to mapFill(snapshot.code(it.uid,it.parent,live).code,v.dark) }
    }
    val currentTransform by rememberUpdatedState(Transform(Offset(centerX,centerY),zoom))
    val overview = zoom < 1.75f
    val visibleWarnings = remember(snapshot, live, settings.mapHidden, now) {
        if (!live || !snapshot.warningsAvailable) emptyList() else snapshot.warnings
            .filter { it.kind !in settings.mapHidden && now - it.published < WARNING_LIFETIME }
            .sortedByDescending(Warning::published)
    }
    val markers = remember(visibleWarnings, overview, lookup) {
        visibleWarnings.groupBy { item ->
            if (overview) lookup[item.uid]?.parent ?: item.uid else item.uid
        }
    }
    val currentMarkers by rememberUpdatedState(markers)
    fun position(offset: Offset, scale: Float) {
        val point = bounded(offset)
        centerX = point.x
        centerY = point.y
        zoom = scale
    }
    val circle = with(LocalDensity.current) { 12.dp.toPx() }
    val border = with(LocalDensity.current) { 1.dp.toPx() }

    Column(Modifier.fillMaxSize().padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)) {
        PageHeading(tr(v.en, "Мапа", "Map")) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = {
                    lookup[settings.primary]?.let { position(it.anchor, if (it.level == 2) 6f else 3f) }
                }, enabled = settings.primary in lookup) {
                    Icon(Icons.Default.LocationOn, tr(v.en, "До основного регіону", "Go to primary region"), tint = v.blue)
                }
                IconButton(onClick = refresh) {
                    Icon(Icons.Default.Refresh, tr(v.en, "Оновити", "Refresh"), tint = v.blue)
                }
                Box {
                    IconButton(onClick = { menu = true }) {
                        Icon(Icons.Default.MoreVert, tr(v.en, "Дії мапи", "Map actions"), tint = v.blue)
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(text = { Text(tr(v.en, "Уся Україна", "All of Ukraine")) }, onClick = {
                            menu = false
                            position(initial, 1f)
                        })
                        DropdownMenuItem(text = { Text(tr(v.en, "Знайти регіон", "Find a region")) }, onClick = {
                            menu = false
                            browse = true
                        })
                        DropdownMenuItem(text = { Text(tr(v.en, "Фільтри", "Filters")) }, onClick = {
                            menu = false
                            filter = true
                        })
                        DropdownMenuItem(text = { Text(tr(v.en, "Позначення", "Map legend")) }, onClick = {
                            menu = false
                            legend = true
                        })
                        DropdownMenuItem(text = {
                            val label = tr(v.en, "Попередження", "Warnings")
                            Text(if (visibleWarnings.isEmpty()) label else "$label (${visibleWarnings.size})")
                        }, onClick = {
                            menu = false
                            showWarnings = true
                        })
                    }
                }
            }
        }
        Glass(Modifier.weight(1f).fillMaxWidth(), radius=27) {
            Canvas(Modifier.fillMaxSize().semantics {
                contentDescription = tr(v.en,"Інтерактивна мапа повітряних тривог","Interactive map of air raid alerts")
            }.pointerInput(geo) {
                detectTransformGestures { centroid, pan, scale, _ ->
                    val transform = currentTransform
                    val w = size.width.toFloat()
                    val h = size.height.toFloat()
                    val oldPoint = transform.unproject(centroid,w,h)
                    val nextZoom = (transform.zoom*scale).coerceIn(1f,13f)
                    val next = Transform(transform.pivot,nextZoom)
                    val pivot = oldPoint - (centroid + pan - Offset(w/2,h/2)) / next.scale(w,h)
                    position(if (nextZoom == 1f) initial else pivot,nextZoom)
                }
            }.pointerInput(geo) {
                detectTapGestures(onTap = { tap ->
                    val transform = currentTransform
                    val w = size.width.toFloat()
                    val h = size.height.toFloat()
                    val nearest = currentMarkers.keys.mapNotNull { id ->
                        lookup[id]?.anchor?.let { id to (transform.locate(it,w,h)-tap).getDistance() }
                    }.minByOrNull { it.second }
                    if (nearest != null && nearest.second < circle * 1.4f) {
                        selected = currentMarkers[nearest.first].orEmpty()
                    } else {
                        val point = transform.unproject(tap,w,h)
                        target = cities.firstOrNull { it.contains(point) }
                            ?: districts.firstOrNull { it.contains(point) }
                            ?: oblasts.firstOrNull { it.contains(point) }
                    }
                }, onDoubleTap = { tap ->
                    val transform = currentTransform
                    position(transform.unproject(tap,size.width.toFloat(),size.height.toFloat()),(transform.zoom*1.7f).coerceAtMost(13f))
                })
            }) {
                val transform = currentTransform
                val scale = transform.scale(size.width,size.height)
                if (scale <= 0) return@Canvas
                val offset = transform.origin(size.width,size.height)
                val boundaries = if (v.dark) Color(0xff0a1830) else Color(0xffe9f2ff)
                withTransform({ translate(offset.x,offset.y); scale(scale,scale,Offset.Zero) }) {
                    for (area in oblasts) {
                        drawPath(area.path,fills.getValue(area.uid))
                    }
                    val districtBorder = if (overview) .38f else .6f
                    for (area in districts) {
                        drawPath(area.path,fills.getValue(area.uid))
                        drawPath(area.path,boundaries.copy(alpha=.43f),style=Stroke(border*districtBorder/scale))
                    }
                    for (city in cities) drawPath(city.path,fills.getValue(city.uid))
                    for (area in oblasts) {
                        drawPath(area.path,boundaries,style=Stroke(border/scale))
                    }
                    geo.firstOrNull { it.level == 0 }?.let {
                        drawPath(it.path,if (v.dark) Color(0xffaecaee) else Color(0xff537395),style=Stroke(border/scale))
                    }
                    lookup[settings.primary]?.let {
                        drawPath(it.path,if(v.dark) Color(0xffb9d4ff) else Color(0xff194a92),style=Stroke(border*2/scale))
                    }
                }
                for ((id, warnings) in markers) {
                    val area = lookup[id] ?: continue
                    val point = transform.locate(area.anchor,size.width,size.height)
                    val kind = warnings.first().kind
                    val tone = warningColor(kind)
                    drawCircle(Color(0xff152035),circle,point)
                    drawCircle(tone,circle,point,style=Stroke(border*1.6f))
                    warningGlyph(kind,point,circle*.68f,tone)
                    if (warnings.size > 1) drawCircle(Color.White,circle*.19f,point + Offset(circle*.73f,-circle*.73f))
                }
            }
            if (geo.isEmpty()) CircularProgressIndicator(Modifier.align(Alignment.Center))
        }
        if (!live) {
            Text(tr(v.en, "Актуальні дані недоступні", "Current data unavailable"),
                Modifier.padding(horizontal = 6.dp, vertical = 3.dp), color = v.dim,
                style = MaterialTheme.typography.bodySmall)
        }
    }
    if (legend) {
        AlertDialog(
            onDismissRequest = { legend = false },
            title = { Text(tr(v.en, "Позначення на мапі", "Map legend")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (code in listOf("R", "P", "Y", "N", "?")) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                            Box(Modifier.size(10.dp).background(mapFill(code, v.dark), CircleShape))
                            Text(statusText(code, v.en))
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { legend = false }) { Text(tr(v.en, "Готово", "Done")) } },
        )
    }
    if (filter) AlertDialog(onDismissRequest={filter=false},
        title={Text(tr(v.en,"Фільтри загроз","Threat filters"))},
        text={Column(Modifier.heightIn(max=440.dp).verticalScroll(rememberScrollState())) {
            threatKinds.forEach { type ->
                SwitchLine(threatName(type,v.en),type !in settings.mapHidden) { visible ->
                    context.store.change { it.copy(mapHidden = if(visible) it.mapHidden-type else it.mapHidden+type) }
                }
            }
        }},confirmButton={TextButton(onClick={filter=false}) {Text(tr(v.en,"Готово","Done"))}})
    if (browse) RegionPicker(geo.filter { it.level > 0 }, settings.primary, { browse = false }) {
        browse=false
        target=it
        position(it.anchor,if(it.level==2) 6f else 3f)
    }
    target?.let { region ->
        val state = snapshot.code(region.uid,region.parent,live)
        AlertDialog(onDismissRequest={target=null},title={Text(region.name(v.en))},text={Column(verticalArrangement=Arrangement.spacedBy(9.dp)) {
            Text(statusText(state.code,v.en),color=statusColor(state.code,v.dark),fontWeight=FontWeight.Bold)
            DetailLine(tr(v.en,"Початок","Started"),dateTime(state.started,v.en))
            if(state.started>0) DetailLine(tr(v.en,"Тривалість","Duration"),elapsed(now-state.started))
            DetailLine(clearLabel(state,v.en),dateTime(state.clear,v.en))
        }},confirmButton={TextButton(onClick={target=null}) {Text(tr(v.en,"Закрити","Close"))}})
    }
    val selectedIds = remember(selected) { selected.map(Warning::id).toSet() }
    val selectedLive = if (showWarnings) visibleWarnings else visibleWarnings.filter { it.id in selectedIds }
    val dismissWarnings: () -> Unit = { showWarnings = false; selected = emptyList() }
    if (showWarnings || selected.isNotEmpty()) AlertDialog(onDismissRequest=dismissWarnings,
        title={Text(tr(v.en,"Публічні попередження","Public warnings"))},text={
            LazyColumn(Modifier.heightIn(max=430.dp),verticalArrangement=Arrangement.spacedBy(15.dp)) {
                if (selectedLive.isEmpty()) item {
                    Text(if (!live || !snapshot.warningsAvailable)
                        tr(v.en, "Дані про загрози недоступні.", "Air threat data unavailable.")
                    else tr(v.en, "Немає актуальних попереджень за цими фільтрами.", "No current warnings match these filters."))
                }
                items(selectedLive,key={it.id}) { warning ->
                    Column(verticalArrangement=Arrangement.spacedBy(5.dp)) {
                        Row(horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically) {
                            Canvas(Modifier.size(21.dp)) { warningGlyph(warning.kind,center,size.minDimension/2,warningColor(warning.kind)) }
                            Text(threatName(warning.kind,v.en),fontWeight=FontWeight.Bold)
                        }
                        Text(lookup[warning.uid]?.name(v.en).orEmpty())
                        DetailLine(tr(v.en,"Джерело","Source"),"Alerts.in.ua")
                        DetailLine(tr(v.en,"Опубліковано","Published"),dateTime(warning.published,v.en))
                        DetailLine(tr(v.en,"Оновлено","Updated"),dateTime(warning.updated,v.en))
                    }
                }
            }
        },confirmButton={TextButton(onClick=dismissWarnings) {Text(tr(v.en,"Закрити","Close"))}})
}

private fun mapFill(code: String, dark: Boolean): Color = when(code) {
    "R" -> Color(if(dark) 0xff9d3e59 else 0xffe47c8e)
    "P" -> Color(if(dark) 0xff87533d else 0xffe5a679)
    "Y" -> Color(if(dark) 0xff806634 else 0xffe7c176)
    "N" -> Color(if(dark) 0xff34695f else 0xff87cbb0)
    else -> Color(if(dark) 0xff415877 else 0xffabc0d9)
}

fun warningColor(kind: String): Color = when(kind) {
    "shahed" -> Color(0xfff4ab5b)
    "drones" -> Color(0xfff7d979)
    "cruise_missiles" -> Color(0xfff8849e)
    "ballistic_missiles" -> Color(0xfff46980)
    "mig31k_departure" -> Color(0xffc0a3ff)
    "guided_aerial_bombs" -> Color(0xffef9cdf)
    "strategic_aircraft_activity" -> Color(0xff7fcaed)
    "tactic_aircraft_activity" -> Color(0xff7bc3a6)
    "unspecified_missiles" -> Color(0xffe6a69e)
    "air_defense" -> Color(0xff85e6d1)
    else -> Color(0xffd9e4fb)
}

fun DrawScope.warningGlyph(kind: String, at: Offset, radius: Float, color: Color) {
    fun point(x: Float,y: Float) = at+Offset(x*radius,y*radius)
    fun line(x: Float,y: Float,u: Float,v: Float) = drawLine(color,point(x,y),point(u,v),radius*.17f,StrokeCap.Round)
    when(kind) {
        "drones", "shahed" -> {
            line(-.83f,.37f,0f,-.63f); line(0f,-.63f,.83f,.37f)
            line(-.83f,.37f,.83f,.37f); line(0f,-.55f,0f,.72f)
            if(kind=="shahed") { line(-.51f,.16f,-.35f,.54f); line(.51f,.16f,.35f,.54f) }
        }
        "cruise_missiles","ballistic_missiles","unspecified_missiles","mig31k_departure" -> {
            line(-.44f,.61f,.47f,-.59f); line(.47f,-.59f,.30f,.06f); line(.47f,-.59f,-.13f,-.23f)
            if(kind=="ballistic_missiles" || kind=="mig31k_departure") line(-.05f,.43f,.50f,.35f)
            if(kind=="mig31k_departure") line(-.55f,-.10f,-.4f,-.48f)
        }
        "guided_aerial_bombs" -> {
            drawCircle(color,radius*.40f,point(0f,.25f),style=Stroke(radius*.16f))
            line(0f,-.15f,0f,-.62f); line(-.28f,-.62f,.28f,-.62f)
        }
        "strategic_aircraft_activity","tactic_aircraft_activity" -> {
            line(0f,-.72f,0f,.67f); line(-.72f,.15f,0f,-.22f); line(0f,-.22f,.72f,.15f)
            line(-.38f,.58f,.38f,.58f)
            if(kind=="strategic_aircraft_activity") line(-.60f,.36f,.60f,.36f)
        }
        "air_defense" -> {
            drawCircle(color,radius*.54f,at,style=Stroke(radius*.13f))
            line(-.75f,0f,-.35f,0f); line(.35f,0f,.75f,0f); line(0f,-.75f,0f,-.35f); line(0f,.35f,0f,.75f)
        }
        else -> {
            line(0f,-.58f,0f,.22f); drawCircle(color,radius*.13f,point(0f,.55f))
        }
    }
}
