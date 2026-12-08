import { createId } from "@paralleldrive/cuid2";
import { eq, inArray } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { getDb } from "@/db";
import { packingItems, tripMembers, trips, user } from "@/db/schema";
import {
  copyPackingTemplateFromTrip,
  createPackingItem,
  deletePackingItem,
  getTripPackingList,
  togglePackingItem,
  updatePackingItem,
} from "@/services/packing";
import {
  createTicket,
  getTripTicketsOverview,
  updateTicket,
} from "@/services/tickets";
import { createTrip, updateTripEmergencyAndLinks } from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

describe("PR #4 Packing Checklist, Anti-IDOR, Cross-Trip Copy & Tickets v2 (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const db = getDb();

    if (createdTripIds.length > 0) {
      await db.delete(trips).where(inArray(trips.id, createdTripIds));
      createdTripIds.length = 0;
    }

    if (createdUserIds.length > 0) {
      await db.delete(user).where(inArray(user.id, createdUserIds));
      createdUserIds.length = 0;
    }
  });

  afterAll(async () => {
    await closeTestDb();
  });

  async function createTestUser(name: string) {
    const db = getDb();
    const [created] = await db
      .insert(user)
      .values({
        id: createId(),
        name,
        email: `pr4-${createId()}@example.com`,
        emailVerified: true,
      })
      .returning();
    createdUserIds.push(created!.id);
    return created!;
  }

  it("enforces strict personal packing 404 isolation (even against trip owner) and shared RBAC", async () => {
    const owner = await createTestUser("Owner");
    const editor = await createTestUser("Editor");
    const viewer = await createTestUser("Viewer");
    const outsider = await createTestUser("Outsider");

    const { trip } = await createTrip(owner.id, {
      title: "札幌雪祭打包測試",
      destination: "Sapporo",
      startDate: "2026-12-10",
      endDate: "2026-12-14",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.id, role: "editor" },
      { tripId: trip.id, userId: viewer.id, role: "viewer" },
    ]);

    // Editor & Viewer each create private personal gear
    const editorPersonal = await createPackingItem(editor.id, trip.id, {
      scope: "personal",
      category: "medicine",
      title: "Editor 私人處方藥",
      quantity: 1,
    });
    const viewerPersonal = await createPackingItem(viewer.id, trip.id, {
      scope: "personal",
      category: "documents",
      title: "Viewer 私人護照影本",
      quantity: 2,
    });

    // Owner creates shared gear & a shared todo assigned to Viewer
    const sharedGear = await createPackingItem(owner.id, trip.id, {
      scope: "shared",
      category: "electronics",
      title: "團體共用 Wifi 蛋",
      quantity: 1,
      isTodo: false,
      assigneeUserId: editor.id,
    });
    const viewerTodo = await createPackingItem(owner.id, trip.id, {
      scope: "shared",
      category: "general",
      title: "行前確認雪地靴防滑套",
      quantity: 1,
      isTodo: true,
      assigneeUserId: viewer.id,
    });

    // Read isolation: Owner NEVER sees editorPersonal or viewerPersonal
    const ownerList = await getTripPackingList(owner.id, trip.id);
    expect(ownerList.items.map((i) => i.title)).toEqual([
      "團體共用 Wifi 蛋",
      "行前確認雪地靴防滑套",
    ]);

    const viewerList = await getTripPackingList(viewer.id, trip.id);
    expect(viewerList.items.map((i) => i.title)).toEqual([
      "Viewer 私人護照影本",
      "團體共用 Wifi 蛋",
      "行前確認雪地靴防滑套",
    ]);

    // Anti-IDOR 404: Owner CANNOT read/update/toggle/delete Editor's or Viewer's personal item
    await expect(
      updatePackingItem(owner.id, trip.id, editorPersonal.id, {
        title: "Tampered",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      togglePackingItem(owner.id, trip.id, viewerPersonal.id, true),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      deletePackingItem(owner.id, trip.id, editorPersonal.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Outsider receives 404 on everything
    await expect(getTripPackingList(outsider.id, trip.id)).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );

    // RBAC on shared items: Viewer cannot create or delete shared items (403)
    await expect(
      createPackingItem(viewer.id, trip.id, {
        scope: "shared",
        category: "gear",
        title: "Viewer 嘗試新增共用",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      deletePackingItem(viewer.id, trip.id, sharedGear.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Viewer CANNOT toggle unassigned sharedGear (403), CAN toggle assigned viewerTodo!
    await expect(
      togglePackingItem(viewer.id, trip.id, sharedGear.id, true),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const toggledByAssignee = await togglePackingItem(
      viewer.id,
      trip.id,
      viewerTodo.id,
      true,
    );
    expect(toggledByAssignee.isChecked).toBe(true);

    // Editor/Owner can toggle any shared item even if assigned to someone else
    const toggledByEditor = await togglePackingItem(
      editor.id,
      trip.id,
      viewerTodo.id,
      false,
    );
    expect(toggledByEditor.isChecked).toBe(false);
  });

  it("copyPackingTemplateFromTrip copies only caller personal + shared items, resets assignee & checked state", async () => {
    const owner = await createTestUser("Source Owner");
    const companion = await createTestUser("Companion");
    const nonMember = await createTestUser("Stranger");

    const { trip: sourceTrip } = await createTrip(owner.id, {
      title: "來源冬季北海道",
      destination: "Hokkaido",
      startDate: "2026-01-10",
      endDate: "2026-01-15",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(sourceTrip.id);

    const db = getDb();
    await db.insert(tripMembers).values({
      tripId: sourceTrip.id,
      userId: companion.id,
      role: "editor",
    });

    // Create personal items for BOTH owner and companion, plus a checked assigned shared item
    await createPackingItem(owner.id, sourceTrip.id, {
      scope: "personal",
      category: "clothing",
      title: "OWNER_SECRET_PERSONAL_THERMAL",
      quantity: 2,
    });
    const compPersonal = await createPackingItem(companion.id, sourceTrip.id, {
      scope: "personal",
      category: "electronics",
      title: "COMPANION_OWN_CAMERA",
      quantity: 1,
    });
    await togglePackingItem(companion.id, sourceTrip.id, compPersonal.id, true);

    const sharedSource = await createPackingItem(owner.id, sourceTrip.id, {
      scope: "shared",
      category: "gear",
      title: "共用冰爪鞋套",
      quantity: 3,
      isTodo: true,
      assigneeUserId: owner.id,
    });
    await togglePackingItem(owner.id, sourceTrip.id, sharedSource.id, true);

    // Companion creates a brand-new target trip and copies structure from sourceTrip
    const { trip: targetTrip } = await createTrip(companion.id, {
      title: "新滑雪旅程",
      destination: "Nagano",
      startDate: "2026-12-20",
      endDate: "2026-12-24",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(targetTrip.id);

    const copied = await copyPackingTemplateFromTrip(
      companion.id,
      targetTrip.id,
      { sourceTripId: sourceTrip.id },
    );

    expect(copied.copiedCount).toBe(2);
    const copiedTitles = copied.items.map((i) => i.title);
    expect(copiedTitles).toContain("COMPANION_OWN_CAMERA");
    expect(copiedTitles).toContain("共用冰爪鞋套");
    expect(copiedTitles).not.toContain("OWNER_SECRET_PERSONAL_THERMAL");

    for (const item of copied.items) {
      expect(item.isChecked).toBe(false);
      expect(item.assigneeUserId).toBeNull();
    }

    // Non-member of source trip receives 404 when attempting to copy
    const { trip: strangerTrip } = await createTrip(nonMember.id, {
      title: "陌生人的旅程",
      destination: "Osaka",
      startDate: "2026-12-20",
      endDate: "2026-12-22",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(strangerTrip.id);

    await expect(
      copyPackingTemplateFromTrip(nonMember.id, strangerTrip.id, {
        sourceTripId: sourceTrip.id,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const persistedRows = await db
      .select()
      .from(packingItems)
      .where(eq(packingItems.tripId, targetTrip.id));
    expect(persistedRows).toHaveLength(2);
  });

  it("persists structured tickets (barcode_format + structured_meta) and trip emergency_info/quick_links", async () => {
    const owner = await createTestUser("Tickets Owner");
    const { trip } = await createTrip(owner.id, {
      title: "票證與緊急資訊測試",
      destination: "Tokyo",
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);

    const createdTicket = await createTicket(owner.id, trip.id, {
      ticketType: "flight",
      visibility: "shared",
      title: "ANA NH860 登機證",
      provider: "ANA",
      bookingReference: "ANA860",
      qrPayload: "M1CHAN/TAI ANA860 HND",
      barcodeFormat: "code128",
      structuredMeta: {
        terminal: "T2",
        gate: "G52",
        seatNumber: "21K",
        baggageAllowance: "23kg x 2",
        pnrNumber: "ANA860",
        flightStatusUrl: "https://example.com/nh860",
      },
    });

    expect(createdTicket.barcodeFormat).toBe("code128");
    expect(createdTicket.structuredMeta?.terminal).toBe("T2");
    expect(createdTicket.structuredMeta?.gate).toBe("G52");

    const updatedTicket = await updateTicket(owner.id, trip.id, createdTicket.id, {
      ticketType: "lodging",
      visibility: "shared",
      title: "新宿酒店入住卡",
      qrPayload: "HOTEL-9901",
      barcodeFormat: "pdf417",
      structuredMeta: {
        bookingReference: "HTL-9901",
        selfCheckInCode: "#9901*",
        checkInTime: "15:00",
        checkOutTime: "11:00",
        luggageRule: "1F 大廳免費寄存",
      },
    });

    expect(updatedTicket.barcodeFormat).toBe("pdf417");
    expect(updatedTicket.structuredMeta?.selfCheckInCode).toBe("#9901*");

    const overview = await getTripTicketsOverview(owner.id, trip.id);
    expect(overview.tickets[0]?.barcodeFormat).toBe("pdf417");

    // Emergency info + Quick links update and rejection check
    const updatedTrip = await updateTripEmergencyAndLinks(owner.id, trip.id, {
      emergencyInfo: {
        insurancePolicyNumber: "POL-2026-XYZ",
        insurance24hHotline: "+852-2123-4567",
        localPolicePhone: "110",
        dietaryRestrictionsNote: "不吃牛肉",
      },
      quickLinks: [
        {
          id: "vjw",
          title: "Visit Japan Web",
          url: "https://vjw-lp.digital.go.jp/",
          note: "入境手續",
        },
      ],
    });

    expect(updatedTrip.emergencyInfo?.localPolicePhone).toBe("110");
    expect(updatedTrip.quickLinks?.[0]?.url).toBe(
      "https://vjw-lp.digital.go.jp/",
    );

    await expect(
      updateTripEmergencyAndLinks(owner.id, trip.id, {
        quickLinks: [
          {
            id: "evil",
            title: "Evil Link",
            url: "javascript:alert(1)",
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
