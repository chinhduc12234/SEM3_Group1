package com.example.giveaid

import android.app.Application
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.core.view.WindowCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val model = remember { ViewModelProvider(this)[AidModel::class.java] }
            GiveAidTheme {
                CompositionLocalProvider(LocalLanguage provides model.language) {
                    LocalGatewayPermission(this) { GiveAid(model, this) }
                }
            }
        }
    }
}

@Composable
private fun LocalGatewayPermission(activity: ComponentActivity, content: @Composable () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val permission = "android.permission.ACCESS_LOCAL_NETWORK"
    val host = remember { java.net.URI(BuildConfig.API_ROOT).host.orEmpty() }
    val requiresPermission = BuildConfig.DEBUG && Build.VERSION.SDK_INT >= 37 &&
        (host == "localhost" || host == "[::1]" || host.endsWith(".local") ||
            Regex("""^(10|127|169\.254|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\..*""").matches(host))
    var granted by remember {
        mutableStateOf(!requiresPermission || context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED)
    }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted = it }
    if (granted) content()
    else {
        val dark = isSystemInDarkTheme()
        SideEffect {
            WindowCompat.getInsetsController(activity.window, activity.window.decorView)
                .isAppearanceLightStatusBars = !dark
        }
        Surface(Modifier.fillMaxSize().safeDrawingPadding(), color = MaterialTheme.colorScheme.background) {
            Screen {
                LanguageSwitch()
                AidPanel {
                    Section("Kết nối máy chủ Give-AID",
                        "Bản phát triển dùng máy chủ trong mạng nội bộ. Cho phép Android truy cập mạng cục bộ để kết nối.")
                    Primary("Cho phép kết nối") {
                        if (context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) granted = true
                        else launcher.launch(permission)
                    }
                }
            }
        }
    }
}

internal class AidModel(application: Application) : AndroidViewModel(application) {
    private val _account = MutableStateFlow<JSONObject?>(null)
    val gateway = Gateway(application) { _account.value = null }
    val language = LanguageState(application, gateway, viewModelScope)
    val account = _account.asStateFlow()
    private val _restoring = MutableStateFlow(true)
    val restoring = _restoring.asStateFlow()

    init {
        viewModelScope.launch {
            try { restore() } catch (e: CancellationException) { throw e } catch (_: Exception) { }
            finally { _restoring.value = false }
        }
    }

    suspend fun restore() {
        _account.value = gateway.restore()
    }

    suspend fun signIn(email: String, password: String) {
        _account.value = gateway.signIn(email, password)
    }

    suspend fun signOut() {
        try { gateway.signOut() } finally { _account.value = null }
    }

    suspend fun refreshAccount() {
        _account.value = gateway.get("/api/auth/me") as JSONObject
    }

    suspend fun clearLocalSession() {
        gateway.clearLocalSession()
        _account.value = null
    }
}

private enum class Destination(val label: String, val icon: Int) {
    HOME("Trang chủ", 0), SUPPORT("Ủng hộ", 5), FEED("Bảng tin", 2), ACCOUNT("Tài khoản", 4)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun GiveAid(model: AidModel, activity: ComponentActivity) {
    val account by model.account.collectAsStateWithLifecycle()
    val restoring by model.restoring.collectAsStateWithLifecycle()
    val messages = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var tab by rememberSaveable { mutableStateOf(Destination.HOME) }
    var guest by rememberSaveable { mutableStateOf(false) }
    var supportCause by rememberSaveable { mutableStateOf("") }
    var supportEntry by rememberSaveable { mutableIntStateOf(0) }
    var unread by remember { mutableIntStateOf(0) }
    var routes by rememberSaveable { mutableStateOf(arrayListOf<String>()) }
    // Resolve organization roles before mounting any public navigation, including saved destinations.
    if (!restoring && account != null) {
        val user = requireNotNull(account)
        val access = rememberServerData(user.getString("id"), live = false) {
            mobileWorkspaces(model.gateway)
        }
        val spaces = access.result?.getOrNull()
        if (spaces == null || spaces.isNotEmpty()) {
            SideEffect {
                WindowCompat.getInsetsController(activity.window, activity.window.decorView)
                    .isAppearanceLightStatusBars = false
            }
            LaunchedEffect(Unit) {
                routes = arrayListOf()
                guest = false
                tab = Destination.HOME
            }
            Surface(Modifier.fillMaxSize(), color = Forest) {
                if (spaces != null) CompositionLocalProvider(LocalCoordinator provides true) {
                    val staff = spaces.filter { hasWorkspaceRole(it, "STAFF") }
                    val coordinators = spaces.filter { hasWorkspaceRole(it, "VOLUNTEER_COORDINATOR") }
                    var staffMode by rememberSaveable(user.text("id")) { mutableStateOf(staff.isNotEmpty()) }
                    if (staff.isNotEmpty() && (staffMode || coordinators.isEmpty())) {
                        StaffDashboard(model, user, staff, if (coordinators.isNotEmpty()) {{ staffMode = false }} else null)
                    } else CoordinatorDashboard(model, user, coordinators, if (staff.isNotEmpty()) {{ staffMode = true }} else null)
                }
                else Column(Modifier.safeDrawingPadding().padding(24.dp),
                    verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                    BrandMark(Modifier.size(72.dp))
                    Spacer(Modifier.height(20.dp))
                    if (access.result == null) CircularProgressIndicator(color = Color.White)
                    else {
                        Text("Không thể xác minh quyền truy cập.", color = Color.White)
                        Button(access::refresh) { Text("Thử lại") }
                        TextButton({ scope.launch { model.clearLocalSession() } }) { Text("Đăng xuất", color = Color.White) }
                    }
                }
            }
            return
        }
    }
    val current = routes.lastOrNull()
    LaunchedEffect(account?.text("id"), current) {
        unread = 0
        if (account != null) while (true) {
            try {
                unread = (model.gateway.get("/api/notifications/unread-count") as JSONObject).optInt("count")
            } catch (e: CancellationException) { throw e } catch (_: Exception) { }
            delay(30_000)
        }
    }
    val holder = rememberSaveableStateHolder()
    val back = {
        current?.let { holder.removeState(it) }
        if (routes.isNotEmpty()) routes = ArrayList(routes.dropLast(1)) else tab = Destination.HOME
    }
    val open: (String) -> Unit = { route ->
        if (routes.lastOrNull() != route) routes = ArrayList(routes + route)
    }
    val protected: (String) -> Unit = { route ->
        if (account != null) open(route) else open("login|$route")
    }
    val notice: (String) -> Unit = { scope.launch { messages.showSnackbar(it) } }
    val route = current?.substringBefore('|')
    val welcome = !restoring && account == null && !guest && current == null
    val authenticating = welcome || route == "login"
    val dark = isSystemInDarkTheme()
    SideEffect {
        WindowCompat.getInsetsController(activity.window, activity.window.decorView)
            .isAppearanceLightStatusBars = !dark && !authenticating && !restoring
    }
    BackHandler(current != null || tab != Destination.HOME, back)
    val title = when (route) {
        "campaign" -> "Chi tiết chiến dịch"
        "money" -> "Quyên góp tiền"
        "kind" -> "Quyên góp hiện vật"
        "volunteer" -> "Đăng ký tình nguyện"
        "team" -> "Quản lý nhóm"
        "execution" -> "Lịch và tiến độ"
        "profile" -> "Thông tin cá nhân"
        "password" -> "Đổi mật khẩu"
        "history" -> "Hoạt động"
        "inbox" -> "Thông báo"
        "payment" -> "Thanh Toán"
        "payment-scan" -> "Quét mã thanh toán"
        "appointment" -> "Lịch giao hiện vật"
        else -> if (tab == Destination.HOME) "Give-AID" else copy(tab.label)
    }
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            if (!authenticating && !restoring) Column {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surface),
                    expandedHeight = 62.dp,
                    title = {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                            if (current == null && tab == Destination.HOME) BrandMark(Modifier.size(36.dp))
                            Text(title, maxLines = 2, style = MaterialTheme.typography.titleLarge)
                        }
                    },
                    navigationIcon = {
                        if (current != null) {
                            val label = copy("Quay lại")
                            IconButton(back, Modifier.semantics { contentDescription = label }) { TabIcon(6) }
                        }
                    },
                    actions = {
                        if (current == null) {
                            val label = copy("Thông báo")
                            IconButton({ open("inbox|") }, Modifier.semantics { contentDescription = label }) {
                                BadgedBox(badge = {
                                    if (unread > 0) Badge { Text(if (unread > 99) "99+" else unread.toString()) }
                                }) { TabIcon(3) }
                            }
                        }
                        Box(Modifier.padding(end = 8.dp)) { LanguageSwitch() }
                    }
                )
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        },
        snackbarHost = {
            SnackbarHost(messages) { data ->
                Snackbar { Text(data.visuals.message) }
            }
        },
        bottomBar = {
            if (current == null && !authenticating && !restoring) {
                Column {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    NavigationBar(containerColor = MaterialTheme.colorScheme.surface, tonalElevation = 0.dp) {
                        Destination.entries.forEach { destination ->
                            val active = tab == destination
                            NavigationBarItem(active, { tab = destination },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedTextColor = MaterialTheme.colorScheme.primary,
                                    selectedIconColor = MaterialTheme.colorScheme.onPrimaryContainer,
                                    indicatorColor = MaterialTheme.colorScheme.primaryContainer
                                ),
                                icon = { TabIcon(destination.icon) },
                                label = { Text(copy(destination.label), maxLines = 2, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                                    fontWeight = if (active) FontWeight.Bold else FontWeight.Medium) })
                        }
                    }
                }
            }
        }
    ) { padding ->
        if (restoring) {
            Surface(Modifier.fillMaxSize(), color = Forest) {
                Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                    BrandMark(Modifier.size(78.dp))
                }
            }
        } else if (authenticating) {
            key(current ?: "welcome") {
                AuthScreen(model, welcome, close = { if (welcome) guest = true else back() }, notice = notice) {
                    guest = false
                    val destination = current?.substringAfter('|').orEmpty()
                    if (destination.substringBefore('|') in setOf("volunteer", "money", "payment")) {
                        current?.let(holder::removeState)
                        val previous = routes.dropLast(1)
                        routes = ArrayList(if (previous.lastOrNull() == destination) previous else previous + destination)
                    } else {
                        if (tab != Destination.FEED) tab = Destination.HOME
                        routes = arrayListOf()
                    }
                }
            }
        } else {
            Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
                if (model.language.hasFailures || model.language.translatingOnDevice) {
                    Surface(color = MaterialTheme.colorScheme.surfaceVariant) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            val translating = model.language.translatingOnDevice
                            Text(
                                if (translating) "Đang chuẩn bị bản dịch…" else "Một phần nội dung chưa dịch được. Đang hiển thị bản gốc.",
                                Modifier.weight(1f),
                                style = MaterialTheme.typography.bodySmall
                            )
                            if (!translating) TextButton(model.language::retry) { Text("Thử dịch lại") }
                        }
                    }
                }
                if (model.language.showsDeviceTranslation) {
                    Image(painterResource(R.drawable.google_translate_attribution), "Powered by Google Translate",
                        Modifier.padding(horizontal = 16.dp, vertical = 5.dp).width(124.dp))
                }
                holder.SaveableStateProvider(current ?: "tab-$tab") {
                    val screen = current ?: tab.name
                    val opacity = remember(screen) { Animatable(0.88f) }
                    LaunchedEffect(screen) { opacity.animateTo(1f, tween(180)) }
                    Box(Modifier.weight(1f).fillMaxWidth().alpha(opacity.value)) {
                        val gateway = model.gateway
                        val id = current?.substringAfter('|').orEmpty()
                        val user = account
                        when (current?.substringBefore('|')) {
                            "history" -> RequireUser(user, { open("login|") }) {
                                HistoryScreen(gateway, open, initialTab = if (id == "money") 1 else 0)
                            }
                            "inbox" -> RequireUser(user, { open("login|") }) { InboxScreen(gateway, open) }
                            "campaign" -> CampaignDetail(gateway, id, user != null, protected, open)
                            "money" -> RequireUser(user, { open("login|$current") }) { MoneyScreen(gateway, id) { open("payment|$it") } }
                            "payment" -> RequireUser(user, { open("login|$current") }) {
                                PaymentScreen(gateway, id, openHistory = { open("history|money") }, openHome = {
                                    tab = Destination.HOME
                                    routes = arrayListOf()
                                })
                            }
                            "payment-scan" -> SandboxQrScannerScreen(gateway)
                            "appointment" -> RequireUser(user, { open("login|$current") }) { AppointmentScreen(gateway, id) }
                            "kind" -> RequireUser(user, { open("login|$current") }) { InKindScreen(gateway, id) { open("appointment|$it") } }
                            "volunteer" -> key(user?.text("id")) {
                                VolunteerScreen(gateway, id, user, login = { open("login|volunteer|$id") },
                                    history = { open("history|") })
                            }
                            "team" -> RequireUser(user, { open("login|$current") }) { TeamScreen(gateway, it) { open("execution|$it") } }
                            "execution" -> RequireUser(user, { open("login|$current") }) { ExecutionScreen(gateway, id) }
                            "profile" -> RequireUser(user, { open("login|$current") }) { EditProfile(model) }
                            "password" -> RequireUser(user, { open("login|$current") }) { PasswordScreen(model) { back(); notice("Đã đổi mật khẩu. Vui lòng đăng nhập lại.") } }
                            else -> when (tab) {
                                Destination.HOME -> GiveAidHome(gateway, { cause ->
                                    supportCause = cause
                                    supportEntry++
                                    tab = Destination.SUPPORT
                                }, { open("campaign|$it") }, { tab = Destination.FEED })
                                Destination.SUPPORT -> key(supportEntry) {
                                    CampaignFeed(gateway, supportCause, support = true) {
                                        open("campaign|$it")
                                    }
                                }
                                Destination.FEED -> CommunityFeed(gateway, user?.text("id")) { open("login|") }
                                Destination.ACCOUNT -> if (user == null) GuestAccount { open("login|") }
                                else ProfileScreen(model, user, open)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun TabIcon(index: Int) {
    val ink = LocalContentColor.current
    Canvas(Modifier.size(22.dp)) {
        val u = size.width / 24
        fun line(x: Int, y: Int, a: Int, b: Int) = drawLine(ink, Offset(x*u, y*u), Offset(a*u,b*u), 1.8f*u)
        // Draw outline glyphs as individual strokes. This is more reliable than
        // Path rendering on the app's current Android/emulator graphics stack.
        fun path(vararg coord: Int) {
            for (i in 2 until coord.size step 2) {
                line(coord[i - 2], coord[i - 1], coord[i], coord[i + 1])
            }
        }
        when (index) {
            0 -> path(2,11,12,3,22,11,20,11,20,21,14,21,14,15,10,15,10,21,4,21,4,11,2,11)
            1 -> { drawCircle(ink, 7*u, Offset(10*u, 10*u), style = Stroke(1.8f*u)); line(15,15,22,22) }
            2 -> { path(5,3,19,3,19,21,5,21,5,3); line(8,8,16,8); line(8,12,16,12); line(8,16,13,16) }
            3 -> { path(3,17,6,14,6,8,8,4,12,3,16,4,18,8,18,14,21,17,3,17); line(10,21,14,21) }
            5 -> {
                val heart = listOf(12 to 21, 9 to 19, 6 to 16, 3 to 12, 2 to 8,
                    3 to 4, 6 to 2, 9 to 3, 12 to 6, 15 to 3, 18 to 2,
                    21 to 4, 22 to 8, 21 to 12, 18 to 16, 15 to 19, 12 to 21)
                heart.zipWithNext().forEach { (a, b) -> line(a.first, a.second, b.first, b.second) }
            }
            6 -> { path(11,4,3,12,11,20); line(3,12,22,12) }
            7 -> {
                drawCircle(ink, 3.5f*u, Offset(8*u, 7*u), style = Stroke(1.8f*u))
                drawCircle(ink, 3*u, Offset(18*u, 9*u), style = Stroke(1.8f*u))
                path(1,21,1,17,4,14,12,14,15,17,15,21)
                path(16,15,20,15,23,18,23,21)
            }
            else -> { drawCircle(ink, 4*u, Offset(12*u, 7*u), style = Stroke(1.8f*u)); path(4,22,4,18,7,15,17,15,20,18,20,22) }
        }
    }
}

@Composable
internal fun Screen(scroll: ScrollState = rememberScrollState(), content: @Composable ColumnScope.() -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 680.dp).fillMaxSize().verticalScroll(scroll)
            .padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp), content = content)
    }
}

@Composable
internal fun Section(title: String, detail: String = "") {
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge)
        if (detail.isNotBlank()) Text(detail, style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
internal fun Primary(label: String, enabled: Boolean = true, action: () -> Unit) =
    Button(action, Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = enabled,
        shape = MaterialTheme.shapes.medium) { Text(label, fontWeight = FontWeight.SemiBold) }

@Composable
internal fun RequireUser(account: JSONObject?, login: () -> Unit, content: @Composable (JSONObject) -> Unit) {
    if (account != null) content(account)
    else Screen {
        Section("Đăng nhập để tiếp tục")
        Primary("Đăng nhập", action = login)
    }
}

internal fun errorMessage(error: Exception) = when (error) {
    is GatewayError -> error.message.orEmpty()
    is java.io.IOException -> "Không kết nối được với Give-AID. Kiểm tra mạng hoặc địa chỉ máy chủ rồi thử lại."
    is IllegalArgumentException -> error.message.orEmpty().ifBlank { "Kiểm tra lại thông tin đã nhập." }
    else -> "Không thể xử lý dữ liệu lúc này. Vui lòng thử lại."
}

internal class FormState(private val scope: kotlinx.coroutines.CoroutineScope) {
    var busy by mutableStateOf(false)
        private set
    var message by mutableStateOf("")
        private set
    var failed by mutableStateOf(false)
        private set
    fun clearFeedback() {
        message = ""
        failed = false
    }
    fun run(success: String = "", work: suspend () -> Unit) {
        if (busy) return
        busy = true
        message = ""
        scope.launch {
            try {
                work()
                message = success
                failed = false
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                message = errorMessage(e)
                failed = true
            } finally { busy = false }
        }
    }
}

@Composable internal fun formState(): FormState {
    val scope = rememberCoroutineScope()
    return remember(scope) { FormState(scope) }
}

private val LocalCoordinator = staticCompositionLocalOf { false }

@Composable
private fun feedbackMessage(value: String) = if (LocalCoordinator.current) workCopy(value) else value

@Composable internal fun Feedback(state: FormState) {
    if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (state.message.isNotEmpty()) {
        val colors = MaterialTheme.colorScheme
        Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.medium,
            color = if (state.failed) colors.errorContainer else colors.primaryContainer,
            contentColor = if (state.failed) colors.onErrorContainer else colors.onPrimaryContainer) {
            Text(feedbackMessage(state.message), Modifier.padding(horizontal = 13.dp, vertical = 10.dp),
                style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable internal fun <T> Load(
    vararg keys: Any?,
    live: Boolean = false,
    fetch: suspend () -> T,
    content: @Composable (T, () -> Unit) -> Unit
) {
    ServerContent(rememberServerData(*keys, live = live, fetch = fetch), content)
}

@Composable internal fun <T> ServerContent(state: ServerData<T>, content: @Composable (T, () -> Unit) -> Unit) {
    val ready = state.result
    when {
        ready == null -> LinearProgressIndicator(Modifier.fillMaxWidth())
        ready.isFailure -> {
            AidPanel(tinted = true) {
                Text(feedbackMessage(errorMessage(ready.exceptionOrNull() as Exception)), color = MaterialTheme.colorScheme.error)
                OutlinedButton(state::refresh) { Text("Thử lại") }
            }
        }
        else -> content(ready.getOrThrow(), state::refresh)
    }
}
