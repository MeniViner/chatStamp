package com.chatstamp.nativebridge

import android.app.LocaleManager
import android.content.Context
import android.os.Build
import android.os.LocaleList
import android.util.JsonReader
import android.util.JsonToken
import androidx.annotation.RequiresApi
import androidx.core.os.LocaleListCompat
import com.facebook.react.modules.i18nmanager.I18nUtil
import java.io.StringReader

/** Install the committed language direction before React creates its first surface. */
object NativeLanguagePolicy {
  @JvmStatic
  fun apply(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < 33) return apply(context, LocaleListCompat.getDefault()[0]?.toLanguageTag())
    return try {
      val manager = context.getSystemService(LocaleManager::class.java)
      migratePreference(context, manager)
      installDirection(context, platformState(manager).language == "he")
      true
    } catch (_: Exception) {
      false
    }
  }

  internal fun readPlatformState(context: Context): AppLocaleState? =
    if (Build.VERSION.SDK_INT < 33) null else platformState(context.getSystemService(LocaleManager::class.java))

  internal fun setPlatformPreference(context: Context, preference: String) {
    if (Build.VERSION.SDK_INT >= 33) {
      require(preference in setOf("en", "he", "system"))
      val manager = context.getSystemService(LocaleManager::class.java)
      manager.applicationLocales = if (preference == "system") LocaleList.getEmptyLocaleList()
        else LocaleList.forLanguageTags(preference)
      installDirection(context, platformState(manager).language == "he")
    }
  }

  @RequiresApi(33)
  private fun migratePreference(context: Context, manager: LocaleManager) {
    val migration = context.getSharedPreferences("chatstamp-language", Context.MODE_PRIVATE)
    if (migration.getBoolean("platform-adopted", false)) return
    if (manager.applicationLocales.isEmpty) {
      val legacy = storedPreference(context)
      if (legacy == "en" || legacy == "he") manager.applicationLocales = LocaleList.forLanguageTags(legacy)
    }
    // Android remains authoritative when the user later switches back to the system language.
    migration.edit().putBoolean("platform-adopted", true).commit()
  }

  @RequiresApi(33)
  private fun platformState(manager: LocaleManager): AppLocaleState {
    val appTag = manager.applicationLocales[0]?.toLanguageTag()
    val preference = appTag?.let { if (resolveLaunchRtl("system", it)) "he" else "en" } ?: "system"
    val rtl = resolveLaunchRtl(preference, manager.systemLocales[0]?.toLanguageTag())
    return AppLocaleState(preference, if (rtl) "he" else "en")
  }

  internal fun apply(context: Context, systemLanguageTag: String?): Boolean {
    val preference = try {
      storedPreference(context)
    } catch (_: Exception) {
      // A failed settings read must preserve the last native policy, not publish defaults.
      return false
    }
    installDirection(context, resolveLaunchRtl(preference, systemLanguageTag))
    return true
  }

  private fun installDirection(context: Context, rtl: Boolean) {
    I18nUtil.instance.allowRTL(context, rtl)
    I18nUtil.instance.forceRTL(context, rtl)
  }

  private fun storedPreference(context: Context): String? =
    readPreference(LocalJsonStore(context).read("settings.v1.json", maxBytes = 64 * 1024))

  private fun readPreference(contents: String?): String? {
    if (contents == null) return null
    return JsonReader(StringReader(contents)).use { reader ->
      reader.isLenient = false
      reader.beginObject()
      var preference: String? = null
      while (reader.hasNext()) {
        val name = reader.nextName()
        if (name == "languagePreference") {
          preference = if (reader.peek() == JsonToken.STRING) reader.nextString() else {
            reader.skipValue()
            null
          }
        } else reader.skipValue()
      }
      reader.endObject()
      check(reader.peek() == JsonToken.END_DOCUMENT)
      preference
    }
  }
}

internal data class AppLocaleState(val preference: String, val language: String)

internal fun resolveLaunchRtl(preference: String?, systemLanguageTag: String?): Boolean = when (preference) {
  "he" -> true
  "en" -> false
  else -> Regex("^(he|iw)(?:[-_]|$)", RegexOption.IGNORE_CASE).containsMatchIn(systemLanguageTag?.trim().orEmpty())
}
