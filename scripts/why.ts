/** Debug: why can nobody cover this brand-process on this date? */
import { generateRoster } from "../src/core/engine/generate";
import { validateRoster } from "../src/core/validation/validate";
import { recommendBackups } from "../src/core/analytics/backup";
import { loadSchedulingContext } from "../src/server/loadContext";
import { prisma } from "../src/server/db";

async function main() {
  const ctx = await loadSchedulingContext(process.argv[2] ?? "2026-03");
  const roster = generateRoster(ctx);
  const snap = { month: roster.month, days: roster.days };
  const v = validateRoster(ctx, snap);
  const gaps = v.issues.filter((i) => i.code === "H06_COVERAGE_SHORTFALL");
  console.log(`${gaps.length} coverage gap(s)\n`);
  for (const g of gaps) {
    console.log(`### ${g.title}`);
    const rec = recommendBackups(ctx, snap, g.brandProcessId!, g.date!);
    console.log(`  ${rec.headline}`);
    for (const c of rec.candidates.slice(0, 5)) {
      const day = snap.days.find((d) => d.employeeId === c.employeeId && d.date === g.date);
      console.log(
        `   + ${c.name.padEnd(22)} score=${String(c.score).padStart(3)} ${c.recommendation.padEnd(12)} dayType=${day?.dayType ?? "?"} shift=${day?.shiftId ?? "-"} load=${c.currentDailyLoad}/${c.dailyCapacity}`,
      );
    }
    for (const b of rec.blocked.slice(0, 4)) console.log(`   - ${b.name.padEnd(22)} BLOCKED ${b.blockedReason}`);
    console.log("");
  }
}
main().catch(console.error).finally(() => prisma.$disconnect());
