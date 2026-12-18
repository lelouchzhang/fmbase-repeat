import { isAxiosError } from "axios";

/**
 * `src/libs/api-failure.ts` —— 服务端取数失败时的纯决策层。
 *
 * 只有用户确实该去别处（会话失效 / 无权限 / 资源不存在）才跳转；
 * 5xx、网络故障等一律原样抛出，交给 error.tsx，否则后端挂掉时
 * 用户只会看到一次莫名其妙的跳转，排查时也没有任何线索。
 *
 * 这里只做「错误 → 决策」的映射，不碰 `next/navigation`，
 * 因此每个分支都能直接单元测试（见 api-failure.spec.ts）；
 * 副作用（redirect / notFound / throw）留在 `api-failure.server.ts`。
 */

/**
 * - login：401，access token 被后端拒绝（过期 / 签名不一致）→ 带 next 回登录页
 * - forbidden：403，组织内角色不足 → 回组织列表
 * - not-found：404，组织 / 项目不存在，或调用者根本不是成员 → 404 页，不泄露存在性
 * - rethrow：其余全部（5xx、网络错误、非 axios 错误）→ 原样抛出
 */
export type ApiFailureDecision =
  | { kind: "login" }
  | { kind: "forbidden" }
  | { kind: "not-found" }
  | { kind: "rethrow" };

/**
 * 状态码来自后端实际抛出的异常：
 * 401 ← JwtAuthGuard，403 ← OrganizationRoleGuard，404 ← OrganizationRoleGuard / 各 service。
 * @param error `catch` 到的任意值
 * @returns 该如何处置这次失败
 */
export function resolveApiFailure(error: unknown): ApiFailureDecision {
  if (!isAxiosError(error)) return { kind: "rethrow" };

  switch (error.response?.status) {
    case 401:
      return { kind: "login" };
    case 403:
      return { kind: "forbidden" };
    case 404:
      return { kind: "not-found" };
    default:
      return { kind: "rethrow" };
  }
}
