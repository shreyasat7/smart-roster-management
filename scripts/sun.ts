import { generateRoster } from "../src/core/engine/generate";
import { loadSchedulingContext } from "../src/server/loadContext";
import { prisma } from "../src/server/db";
async function main(){
  const ctx = await loadSchedulingContext("2026-03");
  const r = generateRoster(ctx);
  const date = process.argv[2] ?? "2026-03-22";
  const emp = new Map(ctx.employees.map(e=>[e.id,e]));
  const rows = r.days.filter(d=>d.date===date);
  const off = rows.filter(d=>d.dayType!=="WORK");
  const bench = ctx.employees.filter(e=>e.podId==="pod-float");
  console.log(`${date}: ${rows.length} rows, ${off.length} off`);
  console.log("Bench status:");
  for(const b of bench){
    const d = rows.find(x=>x.employeeId===b.id)!;
    console.log(`  ${b.name.padEnd(18)} ${d.dayType.padEnd(13)} assignments=${d.assignments.length} note=${d.note ?? ""}`);
  }
  console.log("Off (non-bench), with a dedicated own-desk operating today:");
  for(const d of off.filter(x=>emp.get(x.employeeId)!.podId!=="pod-float")){
    console.log(`  ${emp.get(d.employeeId)!.name.padEnd(22)} ${d.dayType.padEnd(13)} ${d.note ?? ""}`);
  }
}
main().catch(console.error).finally(()=>prisma.$disconnect());
