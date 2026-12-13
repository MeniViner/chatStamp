package com.chatstamp.nativebridge

import android.content.ContentResolver
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.provider.BaseColumns
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.util.Base64
import androidx.exifinterface.media.ExifInterface
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File
import java.security.MessageDigest
import java.time.Instant
import java.time.ZoneId
import java.util.UUID

class ScopedMediaSaverTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val context: Context = instrumentation.targetContext
  private lateinit var cache: File
  private lateinit var chat: String
  private val created = mutableSetOf<Uri>()
  private val zone = ZoneId.of("Asia/Jerusalem")
  private val winter = Instant.parse("2019-02-15T08:30:00Z")
  private val summer = Instant.parse("2020-06-06T10:20:00Z")

  @Before fun prepare() {
    chat = "chatstamp-test-" + UUID.randomUUID().toString().take(8)
    cache = File(context.cacheDir, "chatstamp/$chat").apply { check(mkdirs()) }
  }

  @After fun cleanup() {
    created.forEach { context.contentResolver.delete(it, null, null) }
    cache.deleteRecursively()
  }

  @Test fun preservesExistingCaptureDateAndRewritesOnRequest() = runBlocking {
    val formats = listOf(
      Triple("winter.jpg", Bitmap.CompressFormat.JPEG, "image/jpeg"),
      Triple("winter.png", Bitmap.CompressFormat.PNG, "image/png"),
      Triple("winter.webp", Bitmap.CompressFormat.WEBP_LOSSLESS, "image/webp")
    )
    val inputs = formats.map { (name, format, mime) ->
      val file = File(cache, name)
      Bitmap.createBitmap(24, 24, Bitmap.Config.ARGB_8888).let { bitmap ->
        try {
          bitmap.eraseColor(Color.BLUE)
          file.outputStream().use { assertTrue(bitmap.compress(format, 100, it)) }
        } finally {
          bitmap.recycle()
        }
      }
      MediaTimestamps.writeExif(file, winter, zone)
      item(name, file, "photo", mime, summer)
    }
    val archive = archive()
    val preserved = save(inputs, archive)
    val rewritten = save(inputs, archive.copy(duplicateHandling = "keep-both", alwaysUseMessageDate = true))
    for (index in inputs.indices) {
      assertEquals("capture", preserved[index]["timestampSource"])
      assertEquals("verified", preserved[index]["dateVerification"])
      assertEquals(winter.toEpochMilli(), (preserved[index]["mediaStoreDateTaken"] as Number).toLong())
      assertEquals("chat", rewritten[index]["timestampSource"])
      assertEquals("verified", rewritten[index]["dateVerification"])
      assertEquals(summer.toEpochMilli(), (rewritten[index]["mediaStoreDateTaken"] as Number).toLong())
      assertExif(preserved[index], "2019:02:15 10:30:00", "+02:00")
      assertExif(rewritten[index], "2020:06:06 13:20:00", "+03:00")
    }
  }

  @Test fun savesUndatedFilesAndResumesCompletedEntriesInTheSameFolder() = runBlocking {
    val first = File(cache, "first.txt").apply { writeText("First test document") }
    val second = File(cache, "second.txt").apply { writeText("Second test document") }
    val a = item("folder A/notes.txt", first, "document", "text/plain", null, "notes.txt")
    val b = item("folder B/notes.txt", second, "document", "text/plain", null, "notes.txt")
    val options = archive().copy(timestampFolder = true)
    val original = save(listOf(a), options).single()
    val resumed = save(listOf(a, b), options)
    assertEquals("saved", original["outcome"])
    assertEquals("date-unavailable", original["verificationReason"])
    assertNull(original["targetTimestampMillis"])
    assertEquals("skipped", resumed[0]["outcome"])
    assertEquals(original["insertedUri"], resumed[0]["insertedUri"])
    assertEquals("saved", resumed[1]["outcome"])
    assertEquals(original["outputDirectory"], resumed[1]["outputDirectory"])
    assertNotEquals(original["displayName"], resumed[1]["displayName"])
    assertArrayEquals(second.readBytes(), read(resumed[1]))
    val repeated = save(listOf(a, b), options)
    assertEquals(resumed.map { it["insertedUri"] }, repeated.map { it["insertedUri"] })
    assertTrue(repeated.all { it["outcome"] == "skipped" })
  }

  @Test fun preservesTheOldVideoWhenItsReplacementDateCannotBeVerified() = runBlocking {
    val file = File(cache, "sample.mp4")
    instrumentation.context.assets.open("dated-video.mp4").use { input ->
      file.outputStream().use { input.copyTo(it) }
    }
    val options = archive().copy(alwaysUseMessageDate = true)
    val first = item("sample.mp4", file, "video", "video/mp4", winter)
    val old = save(listOf(first), options).single()
    assertEquals("verified", old["dateVerification"])
    val oldBytes = read(old)
    val unsupported = first.copy(timestampMillis = Instant.parse("2080-01-01T00:00:00Z").toEpochMilli().toDouble())
    val replacement = save(listOf(unsupported), options.copy(duplicateHandling = "replace-existing")).single()
    assertEquals("saved", replacement["outcome"])
    assertNotEquals("verified", replacement["dateVerification"])
    assertEquals("previous-file-kept", replacement["replacementWarning"])
    assertArrayEquals(file.readBytes(), read(replacement))
    assertArrayEquals(oldBytes, read(old))
  }

  @Test fun savesEveryMixedSelectionInOneDownloadsFolderAndSkipsTheSameUrisOnRerun() = runBlocking {
    val inputs = mixedItems()
    val options = archive().copy(organizationMode = "all-in-one", alwaysUseMessageDate = true,
      folderLabels = OutputFolderLabels())
    val output = save(inputs, options)
    val relative = "${Environment.DIRECTORY_DOWNLOADS}/ChatStamp/$chat/"
    val expectedDirectory = "${Environment.getExternalStorageDirectory().absolutePath}/${relative.trimEnd('/')}"
    assertEquals(inputs.map { it.entryId }, output.map { it["entryId"] })
    assertTrue(output.all { it["outcome"] == "saved" })
    assertTrue(output.all { it["outputDirectory"] == expectedDirectory && it["exportDirectory"] == expectedDirectory })
    assertEquals(inputs.size, output.map { it["insertedUri"] }.toSet().size)
    assertExif(output[0], "2019:02:15 10:30:00", "+02:00")
    val movieUri = Uri.parse(output[1]["insertedUri"] as String)
    requireNotNull(context.contentResolver.openFileDescriptor(movieUri, "r")).use { descriptor ->
      MediaMetadataRetriever().use { retriever ->
        retriever.setDataSource(descriptor.fileDescriptor)
        assertEquals(summer, MediaTimestamps.readVideo(retriever))
      }
    }
    for ((item, row) in inputs.zip(output).drop(2)) {
      assertArrayEquals(File(cache, item.filename).readBytes(), read(row))
    }
    assertEquals(true, output[4]["sourceIsTranscript"])
    for (row in output.takeLast(2)) {
      assertEquals("unverified", row["dateVerification"])
      assertEquals("date-unavailable", row["verificationReason"])
      assertNull(row["targetTimestampMillis"])
    }
    val stored = storedRows()
    assertEquals(inputs.size, stored.size)
    assertEquals(inputs.map { it.filename }.toSet(), stored.map { it.name }.toSet())
    assertTrue(stored.all { it.relativePath == relative && !it.pending })
    for (row in output.take(2).filter { it["dateVerification"] == "verified" }) {
      assertEquals((row["targetTimestampMillis"] as Number).toLong(), stored.single { it.name == row["filename"] }.taken)
    }

    val rerun = save(inputs, options)
    assertEquals(output.map { it["insertedUri"] }, rerun.map { it["insertedUri"] })
    assertTrue(rerun.all { it["outcome"] == "skipped" })
    val afterRerun = storedRows()
    assertEquals(stored.map { it.id }.toSet(), afterRerun.map { it.id }.toSet())
    assertTrue(afterRerun.all { it.relativePath == relative && !it.pending })
  }

  @Test fun groupedSelectionPublishesEachTypeInASiblingFolderAndReportsTheExportParent() = runBlocking {
    val inputs = mixedItems().map { it.copy(timestampMillis = null, dateSource = "none") }
    val options = archive().copy(organizationMode = "by-file-type", folderLabels = OutputFolderLabels())
    val relative = "${Environment.DIRECTORY_DOWNLOADS}/ChatStamp/$chat"
    val root = "${Environment.getExternalStorageDirectory().absolutePath}/$relative"
    val categoryByFile = mapOf("photo.jpg" to "Photos", "video.mp4" to "Videos", "audio.mp3" to "Audio",
      "contact.vcf" to "Documents", "_chat.txt" to "Documents")

    val output = save(inputs, options)

    assertEquals(inputs.map { it.entryId }, output.map { it["entryId"] })
    for ((item, row) in inputs.zip(output)) {
      assertEquals("saved", row["outcome"])
      assertEquals(root, row["exportDirectory"])
      assertEquals("$root/${categoryByFile.getValue(item.filename)}", row["outputDirectory"])
      assertArrayEquals(File(cache, item.filename).readBytes(), read(row))
    }
    val stored = storedRows()
    assertEquals(inputs.size, stored.size)
    assertEquals(categoryByFile.mapValues { (_, name) -> "$relative/$name/" }, stored.associate { it.name to it.relativePath })
    assertTrue(stored.none { it.pending })

    val rerun = save(inputs, options.copy(chatFolderName = "$chat changed",
      folderLabels = OutputFolderLabels(documents = "Changed documents")))

    assertTrue(rerun.all { it["outcome"] == "skipped" && it["exportDirectory"] == root })
    assertEquals(output.map { it["insertedUri"] }, rerun.map { it["insertedUri"] })
    assertEquals(stored.map { it.id }.toSet(), storedRows().map { it.id }.toSet())
  }

  @Test fun aMissingSourceGetsAFailureReceiptWithoutDroppingSubsequentFiles() = runBlocking {
    val first = File(cache, "first.txt").apply { writeText("First document") }
    val missing = File(cache, "missing.txt")
    val last = File(cache, "last.txt").apply { writeText("Last document") }
    val inputs = listOf(first, missing, last).map { item(it.name, it, "document", "text/plain", null) }
    val output = save(inputs, archive().copy(organizationMode = "all-in-one"))
    assertEquals(inputs.map { it.entryId }, output.map { it["entryId"] })
    assertEquals(listOf("saved", "failed", "saved"), output.map { it["outcome"] })
    assertNotNull(output[1]["failureCode"])
    assertNull(output[1]["insertedUri"])
    assertEquals(setOf(first.name, last.name), storedRows().map { it.name }.toSet())
    assertArrayEquals(last.readBytes(), read(output[2]))
  }

  @Test fun anUngrantedTreeFailsBeforeSavingAndNeverFallsBackToDownloads() = runBlocking {
    val tree = DocumentsContract.buildTreeDocumentUri("com.android.externalstorage.documents", "primary:$chat")
    val source = File(cache, "notes.txt").apply { writeText("Must not be saved") }
    val inputs = listOf(item(source.name, source, "document", "text/plain", null))
    val options = archive().copy(treeUri = tree.toString(), organizationMode = "all-in-one")

    val failure = runCatching { save(inputs, options) }.exceptionOrNull() as? OperationFailure

    assertEquals("PERMISSION_LOST", failure?.code)
    assertTrue(storedRows().isEmpty())
  }

  private fun mixedItems(): List<ScopedSaveItem> {
    val photo = File(cache, "photo.jpg")
    val bitmap = Bitmap.createBitmap(24, 24, Bitmap.Config.ARGB_8888)
    try {
      bitmap.eraseColor(Color.BLUE)
      photo.outputStream().use { assertTrue(bitmap.compress(Bitmap.CompressFormat.JPEG, 100, it)) }
    } finally {
      bitmap.recycle()
    }
    val video = File(cache, "video.mp4")
    instrumentation.context.assets.open("dated-video.mp4").use { input ->
      video.outputStream().use { input.copyTo(it) }
    }
    val audio = File(cache, "audio.mp3").apply { writeBytes(silentMp3()) }
    val document = File(cache, "contact.vcf").apply {
      writeText("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Test Contact\r\nEND:VCARD\r\n")
    }
    val transcript = File(cache, "_chat.txt").apply { writeText("15/02/2019, 10:30 - Test: Export") }
    return listOf(
      item(photo.name, photo, "photo", "image/jpeg", winter),
      item(video.name, video, "video", "video/mp4", summer),
      item(audio.name, audio, "audio", "audio/mpeg", winter),
      item(document.name, document, "document", "text/x-vcard", null),
      item(transcript.name, transcript, "document", "text/plain", null).copy(sourceIsTranscript = true)
    )
  }

  private data class StoredRow(val id: Long, val name: String, val relativePath: String, val pending: Boolean, val taken: Long)

  private fun storedRows(): List<StoredRow> {
    val columns = arrayOf(BaseColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH,
      MediaStore.MediaColumns.IS_PENDING, MediaStore.MediaColumns.DATE_TAKEN)
    val args = Bundle().apply {
      putInt(MediaStore.QUERY_ARG_MATCH_PENDING, MediaStore.MATCH_INCLUDE)
      putString(ContentResolver.QUERY_ARG_SQL_SELECTION, "relative_path LIKE ? AND owner_package_name=?")
      putStringArray(ContentResolver.QUERY_ARG_SQL_SELECTION_ARGS, arrayOf("%/ChatStamp/$chat/%", context.packageName))
    }
    val collection = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    return requireNotNull(context.contentResolver.query(collection, columns, args, null)).use { cursor ->
      buildList {
        while (cursor.moveToNext()) {
          add(StoredRow(cursor.getLong(0), cursor.getString(1), cursor.getString(2), cursor.getInt(3) != 0, cursor.getLong(4)))
        }
      }
    }
  }

  private fun silentMp3(): ByteArray = Base64.decode(
    "/+MYxAAAAANIAAAAAExBTUU0LjBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV" +
      "/+MYxDsAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV" +
      "/+MYxHYAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV",
    Base64.DEFAULT
  )

  private fun archive(): ScopedSaveOptions {
    val fingerprint = MessageDigest.getInstance("SHA-256").digest(chat.toByteArray()).joinToString("") { "%02x".format(it) }
    return ScopedSaveOptions(fingerprint, chat, operationId = "$chat-save", workingDirectory = Uri.fromFile(cache).toString(),
      notificationTitle = "Saving test files", notificationCancelLabel = "Cancel")
  }

  private fun item(id: String, file: File, type: String, mime: String, date: Instant?, filename: String = file.name) =
    ScopedSaveItem(id, Uri.fromFile(file).toString(), filename, type, mime, date?.toEpochMilli()?.toDouble(),
      if (date == null) "none" else "chat", zone.id)

  @Suppress("UNCHECKED_CAST")
  private suspend fun save(items: List<ScopedSaveItem>, options: ScopedSaveOptions): List<Map<String, Any?>> {
    val results = ScopedMediaSaver(context).save(items, options)["results"] as List<Map<String, Any?>>
    results.mapNotNull { it["insertedUri"] as? String }.map(Uri::parse).forEach(created::add)
    return results
  }

  private fun read(result: Map<String, Any?>): ByteArray =
    requireNotNull(context.contentResolver.openInputStream(Uri.parse(result["insertedUri"] as String))).use { it.readBytes() }

  private fun assertExif(result: Map<String, Any?>, date: String, offset: String) {
    val uri = Uri.parse(result["insertedUri"] as String)
    val input = context.contentResolver.openInputStream(uri)
    assertNotNull(input)
    input!!.use {
      val exif = ExifInterface(it)
      assertEquals(date, exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL))
      assertEquals(offset, exif.getAttribute(ExifInterface.TAG_OFFSET_TIME_ORIGINAL))
    }
  }
}
