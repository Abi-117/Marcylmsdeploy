
import { useEffect, useState } from "react";
import axios from "axios";

import { PageHeader } from "@/components/dashboard/Primitives";

import {
  Card,
  CardContent,
} from "@/components/ui/card";

import { Badge } from "@/components/ui/badge";

const API = "https://marcylmsdeploy-2.onrender.com/api";

const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const hours = [
  "06:00 AM",
  "07:00 AM",
  "08:00 AM",
  "09:00 AM",
  "10:00 AM",
  "11:00 AM",
  "12:00 PM",
  "01:00 PM",
  "02:00 PM",
  "03:00 PM",
  "04:00 PM",
  "05:00 PM",
  "06:00 PM",
  "07:00 PM",
  "08:00 PM",
  "09:00 PM",
  "10:00 PM",
  "11:00 PM",
];

const formatPlanName = (planType: string) => {
  switch (planType) {
    case "monthly":
      return "Monthly";

    case "quarterly":
      return "Quarterly";

    case "halfYearly":
      return "Half-Yearly";

    case "annual":
      return "Annual";

    default:
      return "Monthly";
  }
};

export default function TeacherSchedule() {
  const user = JSON.parse(
    localStorage.getItem("ms-auth") || "{}"
  )?.state?.user;

  const teacherId = user?.id || user?._id;

  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (teacherId) {
      fetchStudents();
    } else {
      setLoading(false);
    }
  }, [teacherId]);

  const fetchStudents = async () => {
    try {
      setLoading(true);

      const res = await axios.get(
        `${API}/student/teacher/${teacherId}?status=paid`
      );

      setStudents(Array.isArray(res.data) ? res.data : []);

    } catch (err) {
      console.error("FETCH STUDENTS ERROR:", err);
      setStudents([]);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <div className="p-6">Loading schedule...</div>;
  }

  return (
    <div>
      <PageHeader
        title="Weekly Schedule"
        subtitle="Auto generated from student availability"
      />

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <div className="grid min-w-[1200px] grid-cols-[100px_repeat(7,1fr)]">

            {/* HEADER */}

            <div className="border-b border-r border-border bg-muted/30 p-3" />

            {days.map((d) => (
              <div
                key={d}
                className="border-b border-r border-border bg-muted/30 p-3 text-center text-xs font-semibold uppercase"
              >
                {d}
              </div>
            ))}

            {/* TIME ROWS */}

            {hours.map((hour) => (
              <div key={hour} className="contents">

                {/* TIME */}

                <div
                  className="flex flex-col items-center justify-center border-b border-r border-border p-3 text-xs font-semibold"
                >
                  <span>{hour}</span>

                  <span className="text-muted-foreground text-[10px]">
                    ↓
                  </span>

                  <span className="text-[10px] text-muted-foreground">
                    {
                      hours[
                        Math.min(
                          hours.indexOf(hour) + 1,
                          hours.length - 1
                        )
                      ]
                    }
                  </span>
                </div>

                {/* DAYS */}

                {days.map((day) => {

                  const matchedStudents = students.filter(
                    (s: any) =>
                      s.availableDays?.includes(day) &&
                      s.fromTime === hour
                  );

                  // GROUP STUDENTS

                  const groupedStudents = matchedStudents.reduce(
                    (acc: any, student: any) => {
                      if (student.classType === "Group") {
                        const group =
                          student.groupName || "Group";

                        if (!acc[group]) {
                          acc[group] = [];
                        }

                        acc[group].push(student);
                      }

                      return acc;
                    },
                    {}
                  );

                  // INDIVIDUAL STUDENTS

                  const individualStudents =
                    matchedStudents.filter(
                      (s: any) => s.classType !== "Group"
                    );

                  return (
                    <div
                      key={`${day}-${hour}`}
                      className="h-36 overflow-y-auto border-b border-r border-border p-2"
                    >
                      <div className="space-y-2">

                        {/* GROUP CLASSES */}

                        {Object.entries(groupedStudents).map(
                          ([groupName, members]: any) => (
                            <div
                              key={groupName}
                              className="rounded-lg border border-blue-300 bg-blue-50 p-2"
                            >
                              <div className="flex items-center justify-between gap-1">

                                <div className="font-semibold text-blue-700 text-xs">
                                  👥 {groupName}
                                </div>

                                <span className="rounded bg-blue-600 px-2 py-0.5 text-[9px] text-white whitespace-nowrap">
                                  {members.length} Students
                                </span>

                              </div>

                              <div className="mt-2 space-y-1">

                                {members.map((student: any) => (
                                  <div
                                    key={student._id}
                                    className="rounded bg-white p-2 text-[10px]"
                                  >
                                    <div className="font-semibold text-gray-800">
                                      {student.name}
                                    </div>

                                    <div className="text-gray-500">
                                      {student.selectedLevel || "Not Started"}
                                    </div>

                                    {/* PACKAGE NAME */}

                                    <div className="mt-1 font-semibold text-blue-600">
                                      Package:{" "}
                                      {formatPlanName(
                                        student.subscription?.planType
                                      )}
                                    </div>

                                  </div>
                                ))}

                              </div>

                              <div className="mt-2 text-[10px] text-gray-500">
                                {members[0]?.fromTime} - {members[0]?.toTime}
                              </div>
                            </div>
                          )
                        )}

                        {/* INDIVIDUAL CLASSES */}

                        {individualStudents.map((s: any) => (
                          <div
                            key={s._id}
                            className="rounded-lg border border-gold/30 bg-gold-soft p-2"
                          >
                            <div className="flex items-center justify-between">

                              <span className="rounded bg-green-600 px-2 py-0.5 text-[9px] text-white">
                                Individual
                              </span>

                            </div>

                            <div className="text-[11px] font-bold text-gold">
                              {s.courseName ||
                                s.course?.name ||
                                "Course"}
                            </div>

                            <div className="font-semibold">
                              {s.name}
                            </div>

                            <div className="text-[10px] text-muted-foreground">
                              {s.selectedLevel || "Not Started"}
                            </div>

                            {/* PACKAGE NAME */}

                            <div className="mt-1 text-[10px] font-semibold text-purple-600">
                              Package:{" "}
                              {formatPlanName(
                                s.subscription?.planType
                              )}
                            </div>

                            <div className="mt-1 text-[10px]">
                              {s.fromTime} - {s.toTime}
                            </div>

                          </div>
                        ))}

                      </div>
                    </div>
                  );
                })}

              </div>
            ))}

          </div>
        </CardContent>
      </Card>
    </div>
  );
}
