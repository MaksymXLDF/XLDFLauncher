package ua.xldf.tryvoga

import org.junit.Assert.*
import org.junit.Test

class ReliabilityTest {
    @Test fun expiredAndMissingStatusNeverAppearClear() {
        val timestamp = 1_800_000_000_000L
        val snapshot = Snapshot(timestamp,true,mapOf(31 to Alert("N")))
        assertTrue(snapshot.fresh(timestamp+100_000))
        assertFalse(snapshot.fresh(timestamp+150_001))
        assertFalse(snapshot.fresh(timestamp-9_000))
        assertEquals("?",snapshot.code(31,31,false).code)
        assertEquals("?",snapshot.code(-1001,31,true).code)
    }

    @Test fun districtTopicsAndAdditionalRegionsAreDistinct() {
        val areas = listOf(AreaName(38, 8, "", "", 2), AreaName(119, 21, "", "", 2),
            AreaName(-1001, 10, "", "", 2)).associateBy(AreaName::uid)
        val settings = Settings(oblast=8,district=38,extra=setOf(31),notify=true,warnings=setOf("drones"))
        assertEquals(setOf("v1_a_31","v1_a_38","v1_t_8_drones","v1_t_31_drones"),settings.desiredTopics(areas))
        assertTrue(settings.copy(notify=false).desiredTopics(areas).isEmpty())

        val expanded = settings.copy(extra = settings.extra + listOf(119, -1001))
        assertEquals(setOf(31, 38, 119, 10), expanded.alertRegions(areas))
        assertTrue(expanded.desiredTopics(areas).containsAll(setOf("v1_t_10_drones", "v1_t_21_drones")))
        assertTrue(expanded.acceptsWarning(21, 119, areas))
        assertTrue(expanded.acceptsWarning(21, 21, areas))
        assertFalse(expanded.acceptsWarning(21, 120, areas))
        val promoted = expanded.withPrimary(areas.getValue(119))
        assertEquals(119, promoted.savedRegions.first())
        assertEquals(expanded.desiredTopics(areas), promoted.desiredTopics(areas))
    }

    @Test fun rejectsExpiredOrOutOfOrderNotices() {
        val now = 1_800_000_000_000L
        assertFalse(isNoticeNew(now-1,now-1,now))
        assertFalse(isNoticeNew(now-NOTICE_LIFETIME-1,0,now))
        assertTrue(isNoticeNew(now-1000,now-2000,now))
    }

    @Test fun theSameCivilWarningInTwoDistrictsDeduplicatesWithinItsRegion() {
        assertEquals(noticeIdentity("w-42-38","threat",8),noticeIdentity("w-42-41","threat",8))
        assertNotEquals(noticeIdentity("w-42-38","threat",8),noticeIdentity("w-42-31","threat",31))
        assertNotEquals(noticeIdentity("w-42-38","threat",8),noticeIdentity("w-43-38","threat",8))
    }

    @Test fun releaseVersionsCompareNumerically() {
        assertTrue(isNewer("v1.10.0","1.9.9"))
        assertFalse(isNewer("v1.0.0","1.0.0"))
        assertFalse(isNewer("v1.1.0-rc.1","1.0.0"))
        assertFalse(isNewer("broken","1.0.0"))
    }
}
