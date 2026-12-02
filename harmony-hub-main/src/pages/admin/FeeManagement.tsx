import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/dashboard/Primitives";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

const API = "https://marcylmsdeploy-2.onrender.com/api";
const plans = [
  ["monthly", "Monthly"],
  ["quarterly", "Quarterly"],
  ["halfYearly", "Half-Yearly"],
  ["annual", "Annual"],
] as const;
const modes = ["Group", "Individual"] as const;
const currencies = ["INR", "USD"] as const;

type Pricing = Record<string, Record<string, Record<string, number>>>;

export default function FeeManagement() {
  const [courses, setCourses] = useState<any[]>([]);
  const [courseId, setCourseId] = useState("");
  const [pricing, setPricing] = useState<Pricing>({});
  const [year, setYear] = useState(2027);
  const [loading, setLoading] = useState(false);

  const selected = useMemo(
    () => courses.find((course) => course._id === courseId),
    [courses, courseId]
  );

  useEffect(() => {
    fetch(`${API}/courses`)
      .then((response) => response.json())
      .then((rows) => setCourses(Array.isArray(rows) ? rows : []))
      .catch(console.error);
  }, []);

  useEffect(() => {
    if (!selected) return;
    setPricing(selected.pricing || {});
    setYear(selected.pricingYear || 2027);
  }, [selected]);

  const setAmount = (currency: string, mode: string, plan: string, value: string) => {
    setPricing((current) => ({
      ...current,
      [currency]: {
        ...current[currency],
        [mode]: {
          ...current[currency]?.[mode],
          [plan]: value === "" ? 0 : Number(value),
        },
      },
    }));
  };

  const save = async () => {
    if (!selected) return;
    const token = localStorage.getItem("token");
    if (!token) {
      alert("Admin login session not found. Please login again.");
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`${API}/pricing/courses/${courseId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pricing, pricingYear: year }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to save fees");
      setCourses((current) =>
        current.map((course) => course._id === courseId ? result.course : course)
      );
      alert("Fee schedule updated successfully.");
    } catch (error: any) {
      alert(error.message || "Fee update failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Fee Management" subtitle="Manage 2027 monthly, quarterly, half-yearly and annual fees" />
      <Card>
        <CardContent className="grid gap-4 p-5 md:grid-cols-3">
          <div className="space-y-2 md:col-span-2">
            <Label>Choose course / grade</Label>
            <select
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={courseId}
              onChange={(event) => setCourseId(event.target.value)}
            >
              <option value="">Select course</option>
              {courses.map((course) => (
                <option key={course._id} value={course._id}>
                  {course.name} — {course.grade} ({course.mainLevel})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label>Fee schedule year</Label>
            <Input type="number" value={year} onChange={(event) => setYear(Number(event.target.value))} />
          </div>
        </CardContent>
      </Card>

      {!selected ? (
        <p className="rounded-lg border p-6 text-sm text-muted-foreground">Select a course to edit its fees.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{selected.name}</Badge>
            <Badge variant="secondary">{selected.grade}</Badge>
            <Badge variant="secondary">{selected.category}</Badge>
          </div>
          {currencies.map((currency) => (
            <Card key={currency}>
              <CardContent className="space-y-5 p-5">
                <h2 className="text-lg font-semibold">{currency} pricing</h2>
                {modes.map((mode) => (
                  <section key={`${currency}-${mode}`} className="space-y-3">
                    <h3 className="font-medium">{mode} class</h3>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {plans.map(([key, label]) => (
                        <div key={key} className="space-y-1.5">
                          <Label>{label}</Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={pricing[currency]?.[mode]?.[key] ?? ""}
                            placeholder="Enter fee"
                            onChange={(event) => setAmount(currency, mode, key, event.target.value)}
                          />
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </CardContent>
            </Card>
          ))}
          <div className="flex justify-end">
            <Button onClick={save} disabled={loading}>
              {loading ? "Saving..." : "Save fee schedule"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
