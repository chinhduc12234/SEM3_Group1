package com.example.giveaid

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp

internal val Forest = Color(0xFF132E24)
internal val Apricot = Color(0xFFFFBB79)

@Composable
internal fun BrandMark(modifier: Modifier = Modifier) {
    Image(painterResource(R.drawable.giveaid_mark), null, modifier.clip(CircleShape).background(Color.White))
}

@Composable
internal fun AuthScreen(model: AidModel, welcome: Boolean, close: () -> Unit, notice: (String) -> Unit, done: () -> Unit) {
    var formOpen by rememberSaveable { mutableStateOf(!welcome) }
    var register by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    val state = formState()
    val keyboard = LocalSoftwareKeyboardController.current
    val allowed = !state.busy && android.util.Patterns.EMAIL_ADDRESS.matcher(email.trim()).matches() &&
        if (register) name.trim().length >= 2 && password.length >= 12 else password.isNotBlank()

    fun openForm(createAccount: Boolean) {
        if (state.busy) return
        state.clearFeedback()
        register = createAccount
        password = ""
        passwordVisible = false
        formOpen = true
    }

    val back = {
        if (!state.busy) {
            keyboard?.hide()
            password = ""
            passwordVisible = false
            state.clearFeedback()
            if (welcome && formOpen) formOpen = false else close()
        }
    }

    val submit = {
        if (allowed) {
            keyboard?.hide()
            state.run {
                if (register) {
                    model.gateway.post("/api/auth/register",
                        json("email" to email.trim(), "fullName" to name.trim(), "password" to password))
                    register = false
                    notice("Đã tạo tài khoản. Bạn có thể đăng nhập.")
                } else {
                    model.signIn(email.trim(), password)
                    done()
                }
                password = ""
                passwordVisible = false
            }
        }
    }

    BackHandler(formOpen, back)
    Box(Modifier.fillMaxSize().background(Forest)) {
        Image(
            painterResource(R.drawable.giveaid_welcome),
            contentDescription = null,
            modifier = if (formOpen) Modifier.fillMaxWidth().fillMaxHeight(.58f) else Modifier.fillMaxSize(),
            contentScale = ContentScale.Crop,
            alignment = if (formOpen) BiasAlignment(0f, -.45f) else BiasAlignment(.15f, -.8f)
        )
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(
            0f to Color(0xC5122F27), .22f to Color.Transparent, .43f to Color(0x22355043),
            .72f to Color(0xEC102F25), 1f to Forest
        )))

        AnimatedVisibility(
            visible = !formOpen, modifier = Modifier.align(Alignment.BottomCenter),
            enter = fadeIn(tween(230)), exit = fadeOut(tween(120))
        ) {
            Column(
                Modifier.widthIn(max = 520.dp).fillMaxWidth().navigationBarsPadding()
                    .verticalScroll(rememberScrollState()).padding(horizontal = 23.dp, vertical = 24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    BrandMark(Modifier.size(38.dp))
                    Text("Give-AID", color = Color.White, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                }
                Text("Mỗi tấm lòng,", color = Color.White, style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold)
                Text("một niềm hy vọng.", color = Apricot, style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold)
                Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button({ openForm(false) }, Modifier.weight(1f).heightIn(min = 54.dp),
                        shape = RoundedCornerShape(17.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFDFF5E8), contentColor = Forest)) {
                        Text("Đăng nhập", fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton({ openForm(true) }, Modifier.weight(1f).heightIn(min = 54.dp),
                        shape = RoundedCornerShape(17.dp),
                        colors = ButtonDefaults.outlinedButtonColors(containerColor = Color.Transparent, contentColor = Color.White)) {
                        Text("Đăng ký", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        BoxWithConstraints(Modifier.fillMaxSize().imePadding()) {
            val panelHeight = (maxHeight - 92.dp).coerceAtLeast(144.dp)
            AnimatedVisibility(
                visible = formOpen, modifier = Modifier.align(Alignment.BottomCenter),
                enter = slideInVertically(tween(360)) { it } + fadeIn(tween(220)),
                exit = slideOutVertically(tween(260)) { it } + fadeOut(tween(190))
            ) {
                Surface(
                    Modifier.widthIn(max = 560.dp).fillMaxWidth(),
                    shape = RoundedCornerShape(topStart = 34.dp, topEnd = 34.dp),
                    color = MaterialTheme.colorScheme.surface,
                    shadowElevation = 12.dp
                ) {
                    Column(
                        Modifier.heightIn(max = panelHeight).navigationBarsPadding().verticalScroll(rememberScrollState())
                            .padding(start = 24.dp, end = 24.dp, top = 19.dp, bottom = 24.dp).animateContentSize(tween(220)),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            BrandMark(Modifier.size(44.dp))
                            Text(if (register) "Tạo tài khoản" else "Đăng nhập", Modifier.weight(1f),
                                style = MaterialTheme.typography.headlineMedium)
                        }
                        if (register) Field("Họ và tên", name, { name = it.take(200) })
                        Field("Email", email, { email = it.take(256) }, KeyboardType.Email)
                        OutlinedTextField(
                            password, { password = it.take(128) }, Modifier.fillMaxWidth(),
                            label = { Text("Mật khẩu") }, singleLine = true, shape = MaterialTheme.shapes.medium,
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedContainerColor = MaterialTheme.colorScheme.surface,
                                unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                                unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant
                            ),
                            visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = { submit() }),
                            trailingIcon = {
                                TextButton({ passwordVisible = !passwordVisible }) {
                                    Text(if (passwordVisible) "Ẩn" else "Hiện")
                                }
                            },
                            supportingText = if (register) {
                                { Text("Dùng ít nhất 12 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt.") }
                            } else null
                        )
                        Feedback(state)
                        Primary(if (register) "Tạo tài khoản" else "Đăng nhập", allowed, submit)
                        TextButton({ openForm(!register) }, enabled = !state.busy) {
                            Text(if (register) "Tôi đã có tài khoản" else "Tạo tài khoản mới")
                        }
                    }
                }
            }
        }

        Row(
            Modifier.align(Alignment.TopCenter).fillMaxWidth().statusBarsPadding().padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(shape = CircleShape, color = Color(0xF3E9F5EC)) {
                LanguageSwitch(onPhoto = true)
            }
            if (formOpen || welcome) {
                Surface(shape = CircleShape, color = Forest.copy(alpha = .84f)) {
                    TextButton(onClick = if (formOpen) back else close, enabled = !state.busy) {
                        Text(if (formOpen) "Đóng" else "Bỏ qua →", color = Color.White)
                    }
                }
            }
        }
    }
}
