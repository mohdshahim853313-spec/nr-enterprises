"use client";

import React from "react";
import AdminAuthGate from "@/components/admin/AdminAuthGate";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AdminAuthGate>
      <div className="relative min-h-screen bg-[#FAF8F5]">
        {children}
      </div>
    </AdminAuthGate>
  );
}
