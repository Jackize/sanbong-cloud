"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputCls } from "@/components/fields";
import { createTenantAction, type CreateTenantResult } from "../actions";

type Created = Extract<CreateTenantResult, { ok: true }>;

export function NewTenantForm({ rootDomain }: { rootDomain: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    start(async () => {
      const res = await createTenantAction(fd);
      if (res.ok) setCreated(res);
      else setError(res.error);
    });
  }

  if (created) {
    return (
      <div className="space-y-3 rounded-lg border border-border p-4 text-sm">
        <p className="font-medium text-primary">
          Đã tạo {created.slug}.{rootDomain}
        </p>
        <p className="text-muted-foreground">
          Mật khẩu tạm chỉ hiển thị một lần. Hãy gửi cho chủ sân ngay và nhắc đổi mật khẩu.
        </p>
        <dl className="space-y-1">
          <div>
            <dt className="text-muted-foreground">Email đăng nhập</dt>
            <dd className="font-mono">{created.ownerEmail}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Mật khẩu tạm</dt>
            <dd className="select-all font-mono text-base">{created.tempPassword}</dd>
          </div>
        </dl>
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="h-10 px-4" onClick={() => setCreated(null)}>
            Tạo chủ sân khác
          </Button>
          <a href="/admin" className="inline-flex h-10 items-center rounded-md px-4 text-sm text-muted-foreground hover:text-foreground">
            Về danh sách
          </a>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field label="Tên miền con" hint={`Địa chỉ: tên-miền-con.${rootDomain}. Chữ thường, số và dấu gạch ngang.`}>
        <input name="slug" required minLength={3} maxLength={32} autoComplete="off" className={inputCls} />
      </Field>
      <Field label="Tên sân">
        <input name="name" required maxLength={100} autoComplete="off" className={inputCls} />
      </Field>
      <Field label="Số điện thoại sân">
        <input name="phone" type="tel" required maxLength={20} autoComplete="off" className={inputCls} />
      </Field>
      <Field label="Tên chủ sân">
        <input name="ownerName" required maxLength={80} autoComplete="off" className={inputCls} />
      </Field>
      <Field label="Email chủ sân" hint="Dùng để đăng nhập. Mật khẩu tạm sẽ được tạo tự động.">
        <input name="ownerEmail" type="email" required autoComplete="off" className={inputCls} />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending} className="h-10 px-4">
          {pending ? "Đang tạo…" : "Tạo chủ sân"}
        </Button>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </div>
    </form>
  );
}
