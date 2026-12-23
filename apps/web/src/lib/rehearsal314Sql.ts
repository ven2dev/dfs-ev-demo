import "server-only";
import { observeRehearsalSql } from "./rehearsal314.server";

export function observeSql314<T extends object>(sql: T): T {
  return new Proxy(sql, { get(target, key, receiver) {
    const member = Reflect.get(target, key, receiver);
    if (key === "query" && typeof member === "function") return (...args: unknown[]) =>
      observeRehearsalSql(typeof args[0] === "string" ? args[0] : "", () => Reflect.apply(member, target, args));
    return typeof member === "function" ? member.bind(target) : member;
  } });
}
