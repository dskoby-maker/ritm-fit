package fit.ritm.steps

import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Date
import java.util.Locale

class MainActivity : ComponentActivity() {
    private val ink = Color.parseColor("#1F1E1C")
    private val grey = Color.parseColor("#8B857B")
    private val gold = Color.parseColor("#A8844F")
    private val card = Color.parseColor("#FFFDF9")
    private val line = Color.parseColor("#E7E1D6")

    private lateinit var store: Store
    private lateinit var status: TextView
    private lateinit var detail: TextView
    private lateinit var daysBox: LinearLayout
    private lateinit var allow: Button
    private lateinit var sendNow: Button
    private var busy = false

    private val askPermission = registerForActivityResult(PermissionController.createRequestPermissionResultContract()) {
        refresh(); if (it.contains(Steps.READ)) runSync()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        setContentView(buildUi())
        handleLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleLink(intent)
    }

    override fun onResume() {
        super.onResume()
        refresh()
        runSync(quiet = true)
    }

    /** ritmsteps://connect?p=nastya&u=https://script.google.com/…/exec&k=… from the Ritm site. */
    private fun handleLink(intent: Intent?) {
        val data: Uri = intent?.data ?: return
        if (data.scheme != "ritmsteps") return
        val p = data.getQueryParameter("p") ?: "daniil"
        val u = data.getQueryParameter("u") ?: ""
        val k = data.getQueryParameter("k") ?: ""
        if (store.setCode("$u#$k")) {
            store.profile = if (p == "nastya") "nastya" else "daniil"
            store.lastDays = ""; store.lastSync = 0
            toast("Подключено: профиль «${store.personName}»")
            SyncWorker.schedule(this)
            refresh()
            runSync()
        } else toast("Ссылка подключения повреждена. Откройте её из «Ритма» ещё раз.")
        setIntent(Intent(this, MainActivity::class.java))
    }

    private fun runSync(quiet: Boolean = false) {
        if (busy || !store.connected || !Steps.available(this)) return
        busy = true
        status.text = "Отправляю шаги…"
        lifecycleScope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(this@MainActivity)
                if (!Steps.canRead(client)) { if (!quiet) toast("Сначала разрешите доступ к шагам."); return@launch }
                Steps.sync(this@MainActivity)
                SyncWorker.schedule(this@MainActivity)
                if (!quiet) toast("Шаги отправлены в «Ритм»")
            } catch (e: Exception) {
                if (!quiet) toast(e.message ?: "Не удалось отправить шаги.")
            } finally {
                busy = false
                refresh()
            }
        }
    }

    private fun refresh() {
        lifecycleScope.launch {
            val hc = Steps.available(this@MainActivity)
            val granted = hc && Steps.canRead(HealthConnectClient.getOrCreate(this@MainActivity))
            status.text = when {
                !hc -> "Health Connect недоступен"
                !store.connected -> "Не подключено к «Ритму»"
                !granted -> "Нужен доступ к шагам"
                store.lastError.isNotEmpty() -> "Ошибка отправки"
                store.lastSync > 0 -> "Отправлено в «Ритм»"
                else -> "Готово к отправке"
            }
            val when_ = if (store.lastSync > 0) SimpleDateFormat("d MMMM, HH:mm", Locale("ru")).format(Date(store.lastSync)) else "ещё не было"
            detail.text = buildString {
                append("Профиль: ${store.personName}\n")
                append("Последняя отправка: $when_")
                val src = store.lastDays.substringAfter('|', "")
                if (src.isNotEmpty()) append("\nИсточник: $src")
                if (store.lastError.isNotEmpty()) append("\n\n${store.lastError}")
                if (!hc) append("\n\nУстановите или обновите Health Connect из Google Play.")
            }
            allow.visibility = if (hc && !granted) View.VISIBLE else View.GONE
            sendNow.isEnabled = hc && granted && store.connected
            showDays()
        }
    }

    private fun showDays() {
        daysBox.removeAllViews()
        val raw = store.lastDays.substringBefore('|')
        if (raw.isEmpty()) return
        val today = LocalDate.now().toString()
        raw.split(';').mapNotNull { val p = it.split('='); if (p.size == 2) p[0] to (p[1].toLongOrNull() ?: 0L) else null }
            .sortedByDescending { it.first }.forEach { (d, n) ->
                val date = LocalDate.parse(d)
                val label = if (d == today) "Сегодня" else date.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale("ru")).replaceFirstChar { it.uppercase() } + ", " + date.dayOfMonth
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(12), 0, dp(12))
                }
                row.addView(text(label, 15f, ink).apply { layoutParams = LinearLayout.LayoutParams(0, -2, 1f) })
                row.addView(text(String.format(Locale("ru"), "%,d", n).replace(',', ' '), 15f, ink, bold = true))
                daysBox.addView(row)
                daysBox.addView(View(this).apply { setBackgroundColor(line); layoutParams = LinearLayout.LayoutParams(-1, dp(1)) })
            }
    }

    private fun askAccess() {
        lifecycleScope.launch {
            try {
                askPermission.launch(Steps.wanted(HealthConnectClient.getOrCreate(this@MainActivity)))
            } catch (e: Exception) {
                toast("Не удалось открыть Health Connect: ${e.message}")
            }
        }
    }

    private fun manualCode() {
        val input = EditText(this).apply {
            hint = "https://script.google.com/…/exec#…"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0); addView(input) }
        AlertDialog.Builder(this)
            .setTitle("Код подключения")
            .setMessage("Скопируйте код в таблице: меню «Ритм» → «Код подключения». Затем выберите профиль.")
            .setView(box)
            .setPositiveButton("Даниил") { _, _ -> saveCode(input.text.toString(), "daniil") }
            .setNegativeButton("Настя") { _, _ -> saveCode(input.text.toString(), "nastya") }
            .setNeutralButton("Отмена", null)
            .show()
    }

    private fun saveCode(code: String, profile: String) {
        if (!store.setCode(code)) { toast("Код не подходит. Он начинается с https://script.google.com/ и содержит #."); return }
        store.profile = profile; store.lastDays = ""; store.lastSync = 0; store.lastError = ""
        SyncWorker.schedule(this); refresh(); runSync()
    }

    // ---------- simple elegant UI without extra libraries ----------
    private fun buildUi(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(28), dp(22), dp(28))
        }
        root.addView(text("Ритм · Шаги", 30f, ink, serif = true))
        root.addView(text("Шаги из Mi Fitness → Health Connect → Google Таблица «Ритм»", 14f, grey).apply { setPadding(0, dp(6), 0, dp(22)) })

        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(16))
            background = GradientDrawable().apply { setColor(card); cornerRadius = dp(22).toFloat(); setStroke(dp(1), line) }
        }
        status = text("", 22f, ink, serif = true)
        detail = text("", 14f, grey).apply { setPadding(0, dp(8), 0, dp(8)); setLineSpacing(0f, 1.25f) }
        daysBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        panel.addView(status); panel.addView(detail); panel.addView(daysBox)
        root.addView(panel)

        allow = pill("Разрешить доступ к шагам", primary = true) { askAccess() }
        sendNow = pill("Отправить сейчас", primary = false) { runSync() }
        root.addView(allow); root.addView(sendNow)
        root.addView(pill("Ввести код подключения вручную", primary = false) { manualCode() })
        root.addView(text("Проще всего подключиться из «Ритма»: Настройки → «Шаги из Mi Fitness» → «Подключить помощника». Шаги отправляются примерно раз в час и при открытии этого окна.", 13f, grey).apply {
            setPadding(dp(4), dp(18), dp(4), 0); setLineSpacing(0f, 1.25f)
        })
        return ScrollView(this).apply { addView(root); isFillViewport = true; fitsSystemWindows = true }
    }

    private fun text(s: String, size: Float, color: Int, bold: Boolean = false, serif: Boolean = false) = TextView(this).apply {
        text = s; textSize = size; setTextColor(color)
        typeface = when { serif -> Typeface.create(Typeface.SERIF, Typeface.NORMAL); bold -> Typeface.DEFAULT_BOLD; else -> Typeface.DEFAULT }
    }

    private fun pill(label: String, primary: Boolean, onClick: () -> Unit) = Button(this).apply {
        text = label; isAllCaps = false; textSize = 15f; stateListAnimator = null
        setTextColor(if (primary) Color.parseColor("#FBF7F0") else ink)
        background = GradientDrawable().apply {
            setColor(if (primary) ink else card); cornerRadius = dp(28).toFloat()
            if (!primary) setStroke(dp(1), Color.parseColor("#DFD8CC"))
        }
        gravity = Gravity.CENTER
        layoutParams = LinearLayout.LayoutParams(-1, dp(52)).apply { topMargin = dp(12) }
        setOnClickListener { onClick() }
    }

    private fun toast(s: String) = android.widget.Toast.makeText(this, s, android.widget.Toast.LENGTH_LONG).show()
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
}
