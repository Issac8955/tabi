"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogIn, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

interface BoardingPassAuthCardProps {
  googleEnabled: boolean;
  nextPath?: string;
}

function mapAuthErrorMessage(
  error: { code?: string; message?: string } | null | undefined,
  mode: "signin" | "signup" | "google",
): string {
  const code = error?.code ?? "";

  if (code === "INVALID_EMAIL_OR_PASSWORD") {
    return "電郵或密碼不正確，請重新確認。";
  }
  if (code === "USER_ALREADY_EXISTS" || code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
    return "此電郵已經註冊，請直接登入或改用其他電郵。";
  }
  if (code === "PASSWORD_TOO_SHORT") {
    return "密碼長度至少需要 8 個字元。";
  }
  if (code === "TOO_MANY_REQUESTS") {
    return "嘗試次數過多，請稍後再試。";
  }

  if (mode === "signin") {
    return error?.message || "登入失敗，請稍後再試。";
  }
  if (mode === "signup") {
    return error?.message || "註冊失敗，請檢查輸入資料。";
  }
  return error?.message || "Google 登入未能完成，請稍後再試。";
}

export function BoardingPassAuthCard({
  googleEnabled,
  nextPath = "/trips",
}: BoardingPassAuthCardProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"signin" | "signup">("signin");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [signInEmail, setSignInEmail] = useState("");
  const [signInPassword, setSignInPassword] = useState("");

  const [signUpName, setSignUpName] = useState("");
  const [signUpEmail, setSignUpEmail] = useState("");
  const [signUpPassword, setSignUpPassword] = useState("");

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await authClient.signIn.email({
        email: signInEmail.trim(),
        password: signInPassword,
        callbackURL: nextPath,
      });

      if (result.error) {
        const message = mapAuthErrorMessage(result.error, "signin");
        setErrorMessage(message);
        toast.error(message);
        return;
      }

      toast.success("已完成登機驗證");
      router.push(nextPath);
      router.refresh();
    } catch {
      const message = "連線異常，請稍後再試。";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSignUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (signUpPassword.length < 8) {
      const message = "密碼長度至少需要 8 個字元。";
      setErrorMessage(message);
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await authClient.signUp.email({
        name: signUpName.trim(),
        email: signUpEmail.trim(),
        password: signUpPassword,
        callbackURL: nextPath,
      });

      if (result.error) {
        const message = mapAuthErrorMessage(result.error, "signup");
        setErrorMessage(message);
        toast.error(message);
        return;
      }

      toast.success("已建立帳號並完成登入");
      router.push(nextPath);
      router.refresh();
    } catch {
      const message = "連線異常，請稍後再試。";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: nextPath,
      });

      if (result?.error) {
        const message = mapAuthErrorMessage(result.error, "google");
        setErrorMessage(message);
        toast.error(message);
        setIsSubmitting(false);
      }
    } catch {
      const message = "無法啟動 Google 登入，請稍後再試。";
      setErrorMessage(message);
      toast.error(message);
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {googleEnabled ? (
        <>
          <Button
            type="button"
            variant="outline"
            className="w-full bg-surface"
            disabled={isSubmitting}
            onClick={handleGoogleSignIn}
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <span className="font-mono text-xs font-semibold">G</span>
            )}
            <span>使用 Google 帳號登入</span>
          </Button>

          <div className="relative flex items-center py-0.5">
            <div className="w-full border-t border-dashed border-border" />
            <span className="shrink-0 bg-surface px-3 font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              或以電郵通行證
            </span>
            <div className="w-full border-t border-dashed border-border" />
          </div>
        </>
      ) : null}

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          setErrorMessage(null);
          setActiveTab(value === "signup" ? "signup" : "signin");
        }}
      >
        <TabsList className="relative grid w-full grid-cols-2 p-1">
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-sm border border-border/70 bg-card transition-transform duration-200 ease-out motion-reduce:transition-none",
              activeTab === "signup" ? "translate-x-full" : "translate-x-0",
            )}
          />
          <TabsTrigger
            value="signin"
            className="relative z-10 data-[state=active]:bg-transparent"
          >
            登入
          </TabsTrigger>
          <TabsTrigger
            value="signup"
            className="relative z-10 data-[state=active]:bg-transparent"
          >
            註冊
          </TabsTrigger>
        </TabsList>

        {errorMessage ? (
          <div
            role="alert"
            className="mt-3 rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
          >
            {errorMessage}
          </div>
        ) : null}

        <TabsContent value="signin">
          <form onSubmit={handleSignIn} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="signin-email">電郵地址</Label>
              <Input
                id="signin-email"
                type="email"
                autoComplete="email"
                placeholder="traveler@example.com"
                required
                disabled={isSubmitting}
                value={signInEmail}
                onChange={(e) => setSignInEmail(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signin-password">密碼</Label>
              <Input
                id="signin-password"
                type="password"
                autoComplete="current-password"
                placeholder="輸入密碼"
                required
                disabled={isSubmitting}
                value={signInPassword}
                onChange={(e) => setSignInPassword(e.target.value)}
              />
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogIn className="h-4 w-4" aria-hidden="true" />
              )}
              <span>登入查看行程</span>
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="signup">
          <form onSubmit={handleSignUp} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="signup-name">旅人名稱</Label>
              <Input
                id="signup-name"
                type="text"
                autoComplete="name"
                placeholder="你的顯示名稱"
                required
                disabled={isSubmitting}
                value={signUpName}
                onChange={(e) => setSignUpName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-email">電郵地址</Label>
              <Input
                id="signup-email"
                type="email"
                autoComplete="email"
                placeholder="traveler@example.com"
                required
                disabled={isSubmitting}
                value={signUpEmail}
                onChange={(e) => setSignUpEmail(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="signup-password">密碼</Label>
              <Input
                id="signup-password"
                type="password"
                autoComplete="new-password"
                placeholder="至少 8 個字元"
                minLength={8}
                required
                disabled={isSubmitting}
                value={signUpPassword}
                onChange={(e) => setSignUpPassword(e.target.value)}
              />
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <UserPlus className="h-4 w-4" aria-hidden="true" />
              )}
              <span>建立旅本帳號</span>
            </Button>
          </form>
        </TabsContent>
      </Tabs>
    </div>
  );
}
