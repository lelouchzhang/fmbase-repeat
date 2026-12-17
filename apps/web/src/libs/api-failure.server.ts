import { getLoginRedirectTarget } from "@/libs/server-utils";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { resolveApiFailure } from "./api-failure";

/**
 * `src/libs/api-failure.server.ts` —— 服务端取数失败时的执行层。
 *
 * redirect / notFound / 原样抛出。
 *
 * @example（必须 await，且放在 catch 里）：
 * ```ts
 * try {
 *   return (await apiClient.get<T>(url, { headers })).data;
 * } catch (error) {
 *   return await handleApiFailure(error);
 * }
 * ```
 *
 * 注意：`cookies()` / `headers()` 以及任何会 `redirect()` 的调用必须留在 try 之外；
 * 万一它们落进 try，catch 第一行的 `unstable_rethrow` 会把框架错误重新抛出。
 *
 * @param error `catch` 到的任意值
 * @returns 永远不返回：要么跳转，要么抛出
 */
export async function handleApiFailure(error: unknown): Promise<never> {
  // redirect() / notFound() / cookies() 都是靠抛错实现的，被 catch 吞掉就失效了。如果是 Next.js 的特殊错误（redirect、notFound 等），就重新抛出，让框架继续处理。
  unstable_rethrow(error);

  switch (resolveApiFailure(error).kind) {
    case "login":
      // 401：中间件本地校验通过但后端拒绝（过期 / 签名不一致），带 next 回登录页。
      redirect(await getLoginRedirectTarget());
    case "forbidden":
      // 403：组织内角色不足。
      redirect("/organizations");
    case "not-found":
      // 404：组织 / 项目不存在，或调用者不是成员——不泄露资源是否存在。
      notFound();
    case "rethrow":
      // 5xx / 网络故障 / 非 axios 错误：不要假装「没权限」，交给 error.tsx。
      throw error;
  }
}
