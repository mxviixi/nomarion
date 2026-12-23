import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export function registerNotesTests({
  test,
  db,
  rows,
  one,
  asRole,
  expectDatabaseError,
  ids,
  fixture,
}) {
  let note, blockId;
  const create = (
    household,
    id = randomUUID(),
    block = randomUUID(),
    text = "Saturday plans",
  ) =>
    one("select * from public.create_household_note($1,$2,$3,$4)", [
      household,
      id,
      block,
      text,
    ]);
  const mutate = async (
    id,
    operation,
    expected,
    value,
    target = null,
    mutation = randomUUID(),
  ) =>
    (
      await one(
        "select public.mutate_household_note($1,$2,$3,$4,$5,$6::jsonb) as result",
        [id, mutation, operation, expected, target, JSON.stringify(value)],
      )
    ).result;
  test("notes: household members share notes independently of app roles; anonymous and outsiders cannot read or write", async () => {
    await db.query(
      "insert into public.household_members(household_id,user_id,is_admin) values($1,$2,false) on conflict do nothing",
      [fixture.householdA, ids.memberA],
    );
    blockId = randomUUID();
    note = await asRole("authenticated", ids.memberA, () =>
      create(fixture.householdA, randomUUID(), blockId),
    );
    assert.equal(note.created_by, ids.memberA);
    await asRole("authenticated", ids.adminA, async () => {
      assert.equal(
        (
          await one("select * from public.household_notes where id=$1", [
            note.id,
          ])
        ).id,
        note.id,
      );
      assert.equal(
        (
          await rows(
            "select * from public.household_note_revisions where note_id=$1",
            [note.id],
          )
        ).length,
        1,
      );
      for (const table of ["household_notes", "household_note_revisions"]) {
        await expectDatabaseError(
          () => rows(`delete from public.${table}`),
          /permission denied/,
        );
      }
      await expectDatabaseError(
        () =>
          rows("update public.household_notes set household_id=$1", [
            fixture.householdB,
          ]),
        /permission denied/,
      );
    });
    await asRole("authenticated", ids.adminB, async () => {
      assert.deepEqual(
        await rows("select * from public.household_notes where id=$1", [
          note.id,
        ]),
        [],
      );
      assert.deepEqual(
        await rows(
          "select * from public.household_note_revisions where note_id=$1",
          [note.id],
        ),
        [],
      );
      await expectDatabaseError(
        () => mutate(note.id, "title", 1, "Forged"),
        /unavailable/,
      );
      await expectDatabaseError(
        () => create(fixture.householdA),
        /membership required/,
      );
      await expectDatabaseError(
        () => create(fixture.householdB, note.id, blockId),
        /unavailable/,
      );
    });
    await asRole("anon", null, async () => {
      await expectDatabaseError(
        () => rows("select * from public.household_notes"),
        /permission denied/,
      );
      await expectDatabaseError(
        () => rows("select * from public.household_note_revisions"),
        /permission denied/,
      );
      await expectDatabaseError(
        () => create(fixture.householdA),
        /permission denied/,
      );
      await expectDatabaseError(
        () => mutate(note.id, "title", 1, "No"),
        /permission denied/,
      );
    });
  });
  test("notes: targeted versions merge independent edits and reject overlapping stale saves", async () => {
    const title = await asRole("authenticated", ids.adminA, () =>
      mutate(note.id, "title", 1, "Our weekend"),
    );
    assert.equal(title.conflict, false);
    const paragraph = await asRole("authenticated", ids.memberA, () =>
      mutate(
        note.id,
        "edit",
        1,
        { text: "Leave at 10", kind: "text" },
        blockId,
      ),
    );
    assert.equal(paragraph.conflict, false);
    assert.equal(paragraph.note.title, "Our weekend");
    const conflict = await asRole("authenticated", ids.adminA, () =>
      mutate(note.id, "edit", 1, { text: "Leave at 9", kind: "text" }, blockId),
    );
    assert.equal(conflict.conflict, true);
    assert.equal(conflict.note.blocks[0].text, "Leave at 10");
    assert.equal(conflict.note.revision, paragraph.note.revision);
    note = paragraph.note;
  });
  test("notes: independent checkbox/text edits preserve both states, stable ordering, and retry identities", async () => {
    const item = randomUUID(),
      request = randomUUID();
    await asRole("authenticated", ids.memberA, async () => {
      const result = await mutate(
        note.id,
        "add",
        1,
        { text: "Bring fruit", kind: "check" },
        item,
        request,
      );
      const replay = await mutate(
        note.id,
        "add",
        1,
        { text: "Bring fruit", kind: "check" },
        item,
        request,
      );
      assert.equal(replay.note.revision, result.note.revision);
      assert.equal(replay.note.blocks.length, result.note.blocks.length);
      await expectDatabaseError(
        () =>
          mutate(
            note.id,
            "add",
            1,
            { text: "Changed retry", kind: "check" },
            item,
            request,
          ),
        /identity reused/,
      );
      const checked = await mutate(note.id, "check", 1, true, item);
      assert.equal(
        checked.note.content_updated_at,
        result.note.content_updated_at,
      );
      const edited = await mutate(
        note.id,
        "edit",
        1,
        { text: "Bring apples", kind: "check" },
        item,
      );
      assert.equal(edited.conflict, false);
      assert.equal(edited.note.blocks.find((b) => b.id === item).checked, true);
      const staleCheck = await mutate(note.id, "check", 1, false, item);
      assert.equal(staleCheck.conflict, true);
      const staleRemove = await mutate(note.id, "remove", 2, 1, item);
      assert.equal(staleRemove.conflict, true);
      note = edited.note;
    });
    await asRole("authenticated", ids.adminA, () =>
      expectDatabaseError(
        () =>
          mutate(
            note.id,
            "add",
            1,
            { text: "Bring fruit", kind: "check" },
            item,
            request,
          ),
        /identity reused/,
      ),
    );
  });
  test("notes: invalid payloads and foreign block IDs cannot corrupt note contents", async () => {
    await asRole("authenticated", ids.memberA, async () => {
      for (const value of [
        null,
        42,
        {},
        { text: null, kind: "text" },
        { text: "ok", kind: "script" },
        { text: "x".repeat(10001), kind: "text" },
      ]) {
        await expectDatabaseError(
          () => mutate(note.id, "edit", 2, value, blockId),
          /Invalid/,
        );
      }
      await expectDatabaseError(
        () => mutate(note.id, "title", 2, "x".repeat(201)),
        /Invalid title/,
      );
      await expectDatabaseError(
        () => create(fixture.householdA, randomUUID(), randomUUID(), ""),
        /Enter a note/,
      );
      const foreign = await create(fixture.householdA);
      const result = await mutate(
        note.id,
        "edit",
        1,
        { text: "Cross-note", kind: "text" },
        foreign.blocks[0].id,
      );
      assert.equal(result.conflict, true);
      assert.equal(
        (
          await one("select * from public.household_notes where id=$1", [
            foreign.id,
          ])
        ).blocks[0].text,
        "Saturday plans",
      );
      const original = await create(
        fixture.householdA,
        randomUUID(),
        randomUUID(),
        "Original",
      );
      const replay = await create(
        fixture.householdA,
        original.id,
        original.blocks[0].id,
        "Original",
      );
      assert.equal(replay.id, original.id);
      await expectDatabaseError(
        () =>
          create(
            fixture.householdA,
            original.id,
            original.blocks[0].id,
            "Different",
          ),
        /request changed/,
      );
    });
  });
  test("notes: archive is reversible, history is immutable, and restoring cannot revive stale block versions", async () => {
    await asRole("authenticated", ids.memberA, async () => {
      const pinned = await mutate(note.id, "pin", note.revision, true);
      assert.equal(pinned.note.content_updated_at, note.content_updated_at);
      const archived = await mutate(
        note.id,
        "archive",
        pinned.note.revision,
        true,
      );
      assert.ok(archived.note.archived_at);
      assert.equal(
        (
          await mutate(
            note.id,
            "edit",
            2,
            { text: "No", kind: "text" },
            blockId,
          )
        ).conflict,
        true,
      );
      const unarchived = await mutate(
        note.id,
        "archive",
        archived.note.revision,
        false,
      );
      assert.equal(unarchived.note.archived_at, null);
      const restored = await mutate(
        note.id,
        "restore",
        unarchived.note.revision,
        1,
      );
      assert.equal(restored.note.blocks[0].text, "Saturday plans");
      assert.ok(restored.note.blocks[0].version > 2);
      assert.equal(
        (
          await mutate(
            note.id,
            "edit",
            1,
            { text: "Stale", kind: "text" },
            blockId,
          )
        ).conflict,
        true,
      );
      assert.equal(
        (await mutate(note.id, "restore", unarchived.note.revision, 1))
          .conflict,
        true,
      );
      const history = await rows(
        "select * from public.household_note_revisions where note_id=$1 order by revision",
        [note.id],
      );
      assert.equal(history[0].snapshot.blocks[0].text, "Saturday plans");
      assert.equal(history.at(-1).snapshot.revision, restored.note.revision);
      assert.equal(history.at(-1).actor_id, ids.memberA);
      note = restored.note;
    });
  });
  test("notes: validated rich text survives replay, search, completion and both historical formats", async () => {
    await asRole("authenticated", ids.adminA, async () => {
      const original = await create(fixture.householdA);
      const target = original.blocks[0].id;
      const content = {
        text: "Bring lunch",
        kind: "check",
        inline: [
          { text: "Bring ", bold: true },
          {
            text: "lunch",
            italic: true,
            highlight: true,
            href: "https://example.com/picnic",
          },
        ],
      };
      const mutation = randomUUID();
      const rich = await mutate(
        original.id,
        "edit",
        1,
        content,
        target,
        mutation,
      );
      assert.deepEqual(rich.note.blocks[0].inline, content.inline);
      assert.equal(
        (await mutate(original.id, "edit", 1, content, target, mutation)).note
          .revision,
        2,
      );
      assert.equal(
        (
          await mutate(
            original.id,
            "edit",
            1,
            { ...content, kind: "heading1" },
            target,
          )
        ).conflict,
        true,
      );
      const checked = await mutate(original.id, "check", 1, true, target);
      assert.deepEqual(checked.note.blocks[0].inline, content.inline);
      assert.equal(checked.note.blocks[0].version, 2);
      const changed = await mutate(
        original.id,
        "edit",
        2,
        { ...content, kind: "heading2" },
        target,
      );
      assert.equal(changed.note.blocks[0].check_version, 2);
      const search = await rows(
        "select id from public.household_notes where id=$1 and search_text ilike '%Bring lunch%'",
        [original.id],
      );
      assert.equal(search.length, 1);
      const old = await mutate(
        original.id,
        "restore",
        changed.note.revision,
        1,
      );
      assert.equal(old.note.blocks[0].inline, undefined);
      const restored = await mutate(
        original.id,
        "restore",
        old.note.revision,
        2,
      );
      assert.deepEqual(restored.note.blocks[0].inline, content.inline);
      assert.equal(restored.note.blocks[0].kind, "check");
      assert.equal(
        (await mutate(original.id, "edit", 2, content, target)).conflict,
        true,
      );
    });
  });
  test("notes: rejects malformed marks, mismatched text and unsafe URLs atomically", async () => {
    await asRole("authenticated", ids.adminA, async () => {
      const original = await create(fixture.householdA);
      for (const inline of [
        {},
        [{ text: "different" }],
        [{ text: "Saturday plans", bold: "true" }],
        [{ text: "Saturday plans", italic: false }],
        [{ text: "Saturday plans", html: "<img>" }],
        [{ text: "Saturday plans", href: "javascript:alert(1)" }],
        [{ text: "Saturday plans", href: "data:text/html,x" }],
        [{ text: "Saturday plans", href: "https://user:pass@example.com" }],
        [{ text: "Saturday plans", href: "https://example.com/\\bad" }],
        [{ text: "Saturday plans", href: "https://example.com/\nnext" }],
        Array.from({ length: 2001 }, () => ({ text: "x" })),
      ]) {
        await expectDatabaseError(
          () =>
            mutate(
              original.id,
              "edit",
              1,
              { text: "Saturday plans", kind: "text", inline },
              original.blocks[0].id,
            ),
          /format|mark|link/i,
        );
      }
      assert.equal(
        (
          await one("select revision from public.household_notes where id=$1", [
            original.id,
          ])
        ).revision,
        1,
      );
    });
  });
  test("notes: list continuations insert after stable IDs and reject removed anchors", async () => {
    await asRole("authenticated", ids.adminA, async () => {
      const original = await create(fixture.householdA);
      const anchor = original.blocks[0].id,
        tail = randomUUID(),
        middle = randomUUID();
      await mutate(
        original.id,
        "add",
        1,
        { text: "Tail", kind: "heading1" },
        tail,
      );
      const added = await mutate(
        original.id,
        "add",
        1,
        {
          text: "Second",
          kind: "number",
          after: anchor,
          inline: [{ text: "Second", bold: true }],
        },
        middle,
      );
      assert.deepEqual(
        added.note.blocks.map((b) => b.id),
        [anchor, middle, tail],
      );
      const missing = await mutate(
        original.id,
        "add",
        1,
        { text: "Missing", kind: "number", after: randomUUID() },
        randomUUID(),
      );
      assert.equal(missing.conflict, true);
      assert.equal(missing.note.revision, added.note.revision);
    });
  });
  test("notes: removing the creator preserves household notes and immediately revokes their access", async () => {
    await db.query(
      "delete from public.household_members where household_id=$1 and user_id=$2",
      [fixture.householdA, ids.memberA],
    );
    await asRole("authenticated", ids.memberA, async () => {
      assert.deepEqual(
        await rows("select * from public.household_notes where id=$1", [
          note.id,
        ]),
        [],
      );
      assert.deepEqual(
        await rows(
          "select * from public.household_note_revisions where note_id=$1",
          [note.id],
        ),
        [],
      );
      await expectDatabaseError(
        () => mutate(note.id, "title", note.title_version, "Denied"),
        /unavailable/,
      );
    });
    await asRole("authenticated", ids.adminA, async () => {
      assert.equal(
        (
          await one("select * from public.household_notes where id=$1", [
            note.id,
          ])
        ).created_by,
        ids.memberA,
      );
    });
  });
}
