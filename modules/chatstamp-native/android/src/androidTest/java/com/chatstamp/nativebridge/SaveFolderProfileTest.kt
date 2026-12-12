package com.chatstamp.nativebridge

import android.content.ContentResolver
import android.content.ContentUris
import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.provider.BaseColumns
import android.provider.MediaStore
import android.provider.MediaStore.MediaColumns
import android.util.AtomicFile
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File
import java.security.MessageDigest
import java.util.UUID

class SaveFolderProfileTest {
  private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext
  private val hebrew = OutputFolderLabels("שיחה מיובאת", "שולח לא ידוע", "מדיה", "הודעות קוליות", "מדבקות", "מסמכים", "אחר", "ייצוא")
  private lateinit var job: File
  private lateinit var chat: String
  private val created = mutableSetOf<Uri>()
  private val records = mutableSetOf<File>()
  private val nativeRecords get() = File(context.filesDir, "chatstamp-store/save-records")

  @Before fun prepare() {
    chat = "chatstamp-e-" + UUID.randomUUID().toString().take(8)
    job = File(context.cacheDir, "chatstamp/$chat").apply { check(mkdirs()) }
  }

  @After fun cleanup() {
    created.forEach { context.contentResolver.delete(it, null, null) }
    records.forEach { profile ->
      AtomicFile(profile).delete()
      assertTrue(File(profile.parentFile, "${profile.nameWithoutExtension}.entries").deleteRecursively())
    }
    job.deleteRecursively()
  }

  @Test fun profileAndLocalizedTimestampAreDurableBeforeAnyFileIsSaved() {
    val directory = File(job, "records")
    val first = SaveRecords(directory, "new", true, chat, "$chat עברית", hebrew)
    assertTrue(File(directory, "new.json").isFile)
    assertTrue(first.folder.startsWith("ייצוא "))
    val reopened = SaveRecords(directory, "new", true, chat, "$chat English", OutputFolderLabels())
    assertEquals(first.folder, reopened.folder)
    assertEquals("$chat עברית", reopened.chatFolderName)
    assertEquals(hebrew, reopened.labels)
  }

  @Test fun oldRecordRetainsItsEmptyOrNamedExportFolderAndCompletedPath() {
    val directory = File(job, "records").apply { check(mkdirs()) }
    for ((index, folder) in listOf("", "Export 2019-02-15 10-30-oldkey").withIndex()) {
      val oldPath = "Pictures/chatStamp/$chat/$folder/Dana/Media/photo.jpg"
      File(directory, "legacy$index.json").writeText(JSONObject().put("folder", folder)
        .put("entries", JSONObject().put("old-entry-key", JSONObject().put("completed", JSONObject()
          .put("outputPath", oldPath).put("insertedUri", "content://media/owned/11")))).toString())
      val migrated = SaveRecords(directory, "legacy$index", true, chat, "עברית", hebrew)
      assertEquals(folder, migrated.folder)
      assertEquals(chat, migrated.chatFolderName)
      assertEquals(OutputFolderLabels(), migrated.labels)
      assertEquals(oldPath, migrated.completed("old-entry-key")!!.getString("outputPath"))
    }
  }

  @Test fun invalidStoredProfileFallsBackByFieldWithoutChangingItsRoot() {
    val directory = File(job, "records").apply { check(mkdirs()) }
    File(directory, "partial.json").writeText(JSONObject().put("folder", "").put("chatFolderName", chat)
      .put("folderLabels", JSONObject().put("media", "../Media").put("voice", " "))
      .put("entries", JSONObject()).toString())
    val profile = SaveRecords(directory, "partial", false, chat, "עברית", hebrew)
    assertEquals(chat, profile.chatFolderName)
    assertEquals("_Media", profile.labels.media)
    assertEquals("Voice notes", profile.labels.voice)
    assertEquals("Documents", profile.labels.documents)
  }

  @Test fun unreadableExistingRecordIsNotReplacedWithAnEmptyProfile() {
    val directory = File(job, "records").apply { check(mkdirs()) }
    val record = File(directory, "broken.json").apply { writeText("{\"entries\":") }
    val original = record.readText()
    val error = runCatching { SaveRecords(directory, "broken", true, chat, "עברית", hebrew) }.exceptionOrNull()
    assertNotNull(error)
    assertEquals(original, record.readText())
  }

  @Test fun legacyMediaStoreRecordKeepsTheSameUriWhenTheLanguageChanges() = runBlocking {
    val file = File(job, "notes.txt").apply { writeText("Legacy record transport") }
    val options = options().copy(organizationMode = "by-sender-and-type", timestampFolder = true)
    val old = ScopedSaveItem("entry", Uri.fromFile(file).toString(), file.name, "document", "text/plain", relativeFolder = "Dana/Documents")
    val saved = save(listOf(old), options).single()
    val recordFile = profileFile(options)
    assertTrue(recordFile.isFile)
    val exportFolder = JSONObject(recordFile.readText()).getString("folder")
    assertTrue(exportFolder.startsWith("Export "))
    val expectedDirectory = "Download/ChatStamp/$chat/$exportFolder/Dana/Documents"
    assertEquals("${Environment.getExternalStorageDirectory().absolutePath}/$expectedDirectory", saved["outputDirectory"])
    assertMediaStoreRows("$expectedDirectory/", setOf("notes.txt"))
    val entryKey = identity(old.entryId, saved.getValue("outputDirectory"))
    val legacy = JSONObject().put("folder", exportFolder).put("entries", JSONObject()
      .put(entryKey, JSONObject().put("completed", JSONObject(saved))))
    assertTrue(File(nativeRecords, "${recordFile.nameWithoutExtension}.entries").deleteRecursively())
    recordFile.writeText(legacy.toString())
    val repeated = save(listOf(old.copy(relativeFolder = null, senderName = "Dana")), options.copy(
      folderLabels = hebrew, chatFolderName = "$chat עברית")).single()
    assertEquals("skipped", repeated["outcome"])
    assertEquals(saved["insertedUri"], repeated["insertedUri"])
    assertEquals(saved["outputDirectory"], repeated["outputDirectory"])
    assertEquals("${Environment.getExternalStorageDirectory().absolutePath}/$expectedDirectory", repeated["outputDirectory"])
    assertMediaStoreRows("$expectedDirectory/", setOf("notes.txt"))
  }

  @Test fun interruptedReplacementDiscardsOnlyThePendingCopyAndSkipsTheCompletedUri() = runBlocking {
    val source = File(job, "notes.txt").apply { writeText("The original saved bytes") }
    val item = ScopedSaveItem("notes", Uri.fromFile(source).toString(), source.name, "document", "text/plain")
    val options = options()
    val saved = save(listOf(item), options).single()
    val path = "Download/ChatStamp/$chat/"
    val folder = MediaStoreFolder(context, MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), path)
    val replacement = folder.create("replacement.txt", item.mimeType).also(created::add)
    context.contentResolver.openOutputStream(replacement)!!.use { it.write(1) }

    val records = openRecords(options)
    records.updateWriting(identity(item.entryId, folder.label), JSONObject()
      .put("name", "replacement.txt").put("uri", replacement.toString()))

    val retried = save(listOf(item), options).single()
    assertEquals("skipped", retried["outcome"])
    assertEquals(saved["insertedUri"], retried["insertedUri"])
    assertNull(folder.read(replacement))
    assertMediaStoreRows(path, setOf(source.name))
    context.contentResolver.openInputStream(Uri.parse(retried["insertedUri"] as String))!!.use {
      assertArrayEquals(source.readBytes(), it.readBytes())
    }
  }

  @Test fun interruptionAfterPublishReconcilesTheSameUriAndSubsequentRetrySkipsIt() = runBlocking {
    val source = File(job, "published.txt").apply { writeText("Already published") }
    val item = ScopedSaveItem("published", Uri.fromFile(source).toString(), source.name, "document", "text/plain")
    val original = item.copy(timeZone = "Asia/Jerusalem", senderName = "Original", messageIndex = 2,
      sourceTranscriptPath = "original.txt", dateSource = "chat")
    val changed = item.copy(timeZone = "America/New_York", senderName = "Other", messageIndex = 8,
      sourceTranscriptPath = "other.txt", dateSource = "chat")
    val options = options()
    val path = "Download/ChatStamp/$chat/"
    val folder = MediaStoreFolder(context, MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), path)
    val published = folder.create(source.name, item.mimeType).also(created::add)
    context.contentResolver.openOutputStream(published)!!.use { it.write(source.readBytes()) }
    val entryKey = identity(item.entryId, folder.label)
    openRecords(options).updateWriting(entryKey, JSONObject().put("name", source.name)
      .put("dateContext", echoDateContext(JSONObject(), original))
      .put("uri", published.toString()).put("expectedSize", source.length()).put("timestampSource", "none"))
    folder.publish(published)

    val recovered = save(listOf(changed), options).single()
    assertEquals(true, recovered["reconciled"])
    assertEquals("saved", recovered["outcome"])
    assertEquals(published.toString(), recovered["insertedUri"])
    assertNull(openRecords(options).writing(entryKey))
    val retried = save(listOf(changed), options).single()
    assertEquals("skipped", retried["outcome"])
    assertEquals(published.toString(), retried["insertedUri"])
    for (row in listOf(recovered, retried)) {
      assertEquals("Asia/Jerusalem", row["timeZone"])
      assertEquals("Original", row["senderName"])
      assertEquals("original.txt", row["sourceTranscriptPath"])
      assertEquals(2, (row["messageIndex"] as Number).toInt())
    }
    assertMediaStoreRows(path, setOf(source.name))
    context.contentResolver.openInputStream(published)!!.use { assertArrayEquals(source.readBytes(), it.readBytes()) }
  }

  @Test fun partialHebrewExportKeepsItsProfileForCompletedAndNewEntries() = runBlocking {
    val first = File(job, "first.txt").apply { writeText("First") }
    val second = File(job, "second.txt").apply { writeText("Second") }
    val options = options().copy(folderLabels = hebrew, chatFolderName = "$chat עברית",
      organizationMode = "by-sender-and-type", timestampFolder = true)
    val a = ScopedSaveItem("a", Uri.fromFile(first).toString(), first.name, "document", "text/plain")
    val b = ScopedSaveItem("b", Uri.fromFile(second).toString(), second.name, "document", "text/plain")
    val saved = save(listOf(a), options).single()
    val exportFolder = JSONObject(profileFile(options).readText()).getString("folder")
    assertTrue(exportFolder.startsWith("ייצוא "))
    val expectedDirectory = "Download/ChatStamp/$chat עברית/$exportFolder/שולח לא ידוע/מסמכים"
    assertEquals("${Environment.getExternalStorageDirectory().absolutePath}/$expectedDirectory", saved["outputDirectory"])
    assertMediaStoreRows("$expectedDirectory/", setOf("first.txt"))
    val repeated = save(listOf(a, b), options.copy(folderLabels = OutputFolderLabels(), chatFolderName = "$chat English"))
    assertEquals("skipped", repeated[0]["outcome"])
    assertEquals(saved["insertedUri"], repeated[0]["insertedUri"])
    assertEquals("saved", repeated[1]["outcome"])
    assertEquals(saved["outputDirectory"], repeated[1]["outputDirectory"])
    repeated.forEach { assertEquals("${Environment.getExternalStorageDirectory().absolutePath}/$expectedDirectory", it["outputDirectory"]) }
    assertMediaStoreRows("$expectedDirectory/", setOf("first.txt", "second.txt"))
  }

  @Test fun firstFailedAttemptStillKeepsItsChosenProfileForRetry() = runBlocking {
    val file = File(job, "retry.txt")
    val item = ScopedSaveItem("retry", Uri.fromFile(file).toString(), file.name, "document", "text/plain")
    val options = options().copy(folderLabels = hebrew, chatFolderName = "$chat עברית", organizationMode = "by-type")
    val failed = save(listOf(item), options).single()
    assertEquals("failed", failed["outcome"])
    assertEquals("מדיה", OutputFolderLabels.fromJson(JSONObject(profileFile(options).readText()).getJSONObject("folderLabels")).media)
    val expectedDirectory = "Download/ChatStamp/$chat עברית/מסמכים"
    assertMediaStoreRows("$expectedDirectory/", emptySet())
    file.writeText("Retry uses original profile")
    val retried = save(listOf(item), options.copy(folderLabels = OutputFolderLabels(), chatFolderName = "$chat English")).single()
    assertEquals("saved", retried["outcome"])
    assertEquals("${Environment.getExternalStorageDirectory().absolutePath}/$expectedDirectory", retried["outputDirectory"])
    assertMediaStoreRows("$expectedDirectory/", setOf("retry.txt"))
  }

  @Test fun replaceKeepsAnUnrelatedFileWithTheSameName() = runBlocking {
    val firstSource = File(job, "notes.txt").apply { writeText("Text from the first message") }
    val nextSource = File(job, "later/notes.txt").apply {
      check(parentFile!!.mkdir())
      writeText("Text from a different message")
    }
    val options = options().copy(duplicateHandling = "replace-existing")
    val first = ScopedSaveItem("first-message", Uri.fromFile(firstSource).toString(), firstSource.name, "document", "text/plain")
    val next = ScopedSaveItem("next-message", Uri.fromFile(nextSource).toString(), nextSource.name, "document", "text/plain")
    val firstReceipt = save(listOf(first), options).single()
    val nextReceipt = save(listOf(next), options).single()
    assertEquals("saved", firstReceipt["outcome"])
    assertEquals("saved", nextReceipt["outcome"])
    assertNotEquals(firstReceipt["insertedUri"], nextReceipt["insertedUri"])
    for ((source, receipt) in listOf(firstSource to firstReceipt, nextSource to nextReceipt)) {
      val savedUri = Uri.parse(receipt["insertedUri"] as String)
      context.contentResolver.openInputStream(savedUri)!!.use { assertArrayEquals(source.readBytes(), it.readBytes()) }
    }
    assertMediaStoreRows("Download/ChatStamp/$chat/", setOf("notes.txt", nextReceipt["displayName"] as String))
  }

  @Test fun aNewImportGetsItsOwnSafeTimestampFolderAndPreservesTheOriginalTargetDate() = runBlocking {
    val source = File(job, "notes.txt").apply { writeText("Synthetic dated document") }
    val target = 1_550_219_400_000L
    val item = ScopedSaveItem("notes", Uri.fromFile(source).toString(), source.name, "document", "text/plain",
      timestampMillis = target.toDouble(), dateSource = "chat")
    val options = options().copy(timestampFolder = true)
    val first = save(listOf(item), options).single()
    val retry = save(listOf(item), options).single()
    assertEquals("skipped", retry["outcome"])
    assertEquals(first["exportDirectory"], retry["exportDirectory"])
    assertEquals(first["insertedUri"], retry["insertedUri"])

    val nextJob = File(job, "new-import").apply { check(mkdir()) }
    val nextSource = source.copyTo(File(nextJob, source.name))
    val next = save(listOf(item.copy(sourceUri = Uri.fromFile(nextSource).toString())),
      options.copy(workingDirectory = Uri.fromFile(nextJob).toString())).single()
    assertEquals("saved", next["outcome"])
    assertNotEquals(first["exportDirectory"], next["exportDirectory"])
    val safeTimestamp = Regex("Export \\d{4}-\\d{2}-\\d{2} \\d{2}-\\d{2}-\\d{2}-[0-9a-f]{12}")
    for (receipt in listOf(first, next)) {
      assertEquals(target, (receipt["targetTimestampMillis"] as Number).toLong())
      assertTrue(safeTimestamp.matches((receipt["exportDirectory"] as String).substringAfterLast('/')))
    }
  }

  @Test fun serviceInputRoundTripsNewLabelsAndAcceptsOldRelativeFolders() {
    val item = ScopedSaveItem("entry", "file:///cache/item", "item.txt", "document", "text/plain", senderName = "Dana",
      timeZone = "Asia/Jerusalem", timeZoneAssumed = true, datePrecision = "minute", messageIndex = 9,
      sourceDateIso = "2025-01-15T10:00:00.000Z", sourceClockText = "15/01/2025 12:00", sourceTranscriptPath = "chat/source.txt")
    val options = options().copy(folderLabels = hebrew, chatFolderName = "$chat עברית")
    val json = SaveForegroundService.encodeInput(listOf(item), options)
    val decoded = SaveForegroundService.decodeInput(json)
    assertEquals(item, decoded.first.single())
    val evidence = echoDateContext(JSONObject(), decoded.first.single())
    assertEquals("15/01/2025 12:00", evidence.getString("sourceClockText"))
    assertEquals("chat/source.txt", evidence.getString("sourceTranscriptPath"))
    assertEquals("minute", evidence.getString("datePrecision"))
    assertEquals(9, evidence.getInt("messageIndex"))
    assertTrue(evidence.getBoolean("timeZoneAssumed"))
    assertEquals("Asia/Jerusalem", evidence.getString("timeZone"))
    assertEquals("Dana", evidence.getString("senderName"))
    assertEquals(hebrew, decoded.second.folderLabels)
    assertEquals(options.chatFolderName, decoded.second.chatFolderName)
    json.getJSONArray("items").getJSONObject(0).apply { remove("senderName"); put("relativeFolder", "Dana/Documents") }
    json.getJSONObject("options").apply { remove("folderLabels"); remove("chatFolderName"); put("alwaysUseMessageDate", false) }
    val legacy = SaveForegroundService.decodeInput(json)
    assertEquals("Dana/Documents", legacy.first.single().relativeFolder)
    assertNull(legacy.second.folderLabels)
    assertFalse(legacy.second.alwaysUseMessageDate)
  }

  private fun options(): ScopedSaveOptions {
    val fingerprint = MessageDigest.getInstance("SHA-256").digest(chat.toByteArray()).joinToString("") { "%02x".format(it) }
    return ScopedSaveOptions(fingerprint, chat, operationId = "$chat-save", workingDirectory = Uri.fromFile(job).toString(),
      notificationTitle = "Saving test files", notificationCancelLabel = "Cancel")
  }

  private fun profileFile(options: ScopedSaveOptions): File {
    val profile = listOf(options.archiveFingerprint, options.treeUri, chat, options.organizationMode, options.timestampFolder)
    val parts = if (options.timestampFolder && options.workingDirectory.isNotBlank()) profile + options.workingDirectory else profile
    val key = identity(*parts.toTypedArray())
    return File(nativeRecords, "$key.json")
  }

  private fun identity(vararg parts: Any?): String {
    val bytes = JSONArray(parts.toList()).toString().toByteArray(Charsets.UTF_8)
    return MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
  }

  private fun openRecords(options: ScopedSaveOptions): SaveRecords {
    val file = profileFile(options).also(records::add)
    return SaveRecords(nativeRecords, file.nameWithoutExtension, options.timestampFolder, chat)
  }

  private fun assertMediaStoreRows(expectedPath: String, expectedNames: Set<String>) {
    val collection = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    val columns = arrayOf(BaseColumns._ID, MediaColumns.RELATIVE_PATH, MediaColumns.DISPLAY_NAME, MediaColumns.IS_PENDING)
    val args = Bundle().apply {
      putInt(MediaStore.QUERY_ARG_MATCH_PENDING, MediaStore.MATCH_INCLUDE)
      putString(ContentResolver.QUERY_ARG_SQL_SELECTION, "${MediaColumns.RELATIVE_PATH} LIKE ? AND ${MediaColumns.OWNER_PACKAGE_NAME}=?")
      putStringArray(ContentResolver.QUERY_ARG_SQL_SELECTION_ARGS, arrayOf("%/ChatStamp/$chat%", context.packageName))
    }
    val rows = mutableListOf<Triple<String, String, Int>>()
    val cursor = context.contentResolver.query(collection, columns, args, null)
    assertNotNull("The owned test rows must be queryable", cursor)
    cursor!!.use {
      while (it.moveToNext()) {
        created.add(ContentUris.withAppendedId(collection, it.getLong(0)))
        rows.add(Triple(it.getString(1), it.getString(2), it.getInt(3)))
      }
    }
    assertEquals("No duplicate or alternate-language rows may remain", expectedNames.size, rows.size)
    assertEquals(expectedNames, rows.map { it.second }.toSet())
    rows.forEach { (path, _, pending) ->
      assertEquals(expectedPath, path)
      assertEquals("Every result must be published", 0, pending)
    }
  }

  @Suppress("UNCHECKED_CAST")
  private suspend fun save(items: List<ScopedSaveItem>, options: ScopedSaveOptions): List<Map<String, Any?>> {
    records.add(profileFile(options))
    val result = ScopedMediaSaver(context).save(items, options)["results"] as List<Map<String, Any?>>
    result.mapNotNull { it["insertedUri"] as? String }.map(Uri::parse).forEach(created::add)
    return result
  }
}
