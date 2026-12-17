
import { useEffect, useState } from "react";
import axios from "axios";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

const API = "https://marcylmsdeploy-2.onrender.com/api";

export default function TeacherFeedback() {
  const auth = JSON.parse(
    localStorage.getItem("ms-auth") || "{}"
  );

  const teacher = auth?.state?.user;
  const teacherId = teacher?._id || teacher?.id;

  const token =
    auth?.state?.token ||
    auth?.token ||
    auth?.state?.user?.token ||
    localStorage.getItem("token");

  const [feedbacks, setFeedbacks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchFeedback = async () => {
    if (!teacherId || !token) {
      setError("Login session missing. Please login again.");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError("");

      const res = await axios.get(
        `${API}/feedback/teacher/${teacherId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      setFeedbacks(
        Array.isArray(res.data) ? res.data : []
      );
    } catch (err: any) {
      console.error(
        "TEACHER MESSAGES ERROR:",
        err.response?.data || err.message
      );

      setError(
        err.response?.data?.message ||
        "Unable to load messages."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFeedback();
  }, [teacherId, token]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">
            Student Messages
          </h2>
          <p className="text-sm text-muted-foreground">
            Messages shared by your students
          </p>
        </div>

        <Button variant="outline" onClick={fetchFeedback}>
          Refresh
        </Button>
      </div>

      {loading ? (
        <p className="text-muted-foreground">
          Loading messages...
        </p>
      ) : error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : feedbacks.length === 0 ? (
        <div className="border rounded-xl p-8 text-center text-muted-foreground">
          No messages received yet.
        </div>
      ) : (
        feedbacks.map((f: any) => (
          <Card key={f._id} className="rounded-xl">
            <CardContent className="p-4 space-y-2">
              <div className="font-semibold">
                👤 {f.studentId?.name || "Student"}
              </div>

              <div className="text-sm text-muted-foreground">
                {f.studentId?.email}
              </div>

              <div className="mt-3 p-3 bg-gray-50 rounded-lg text-gray-800 whitespace-pre-wrap">
                {f.message}
              </div>

              <div className="text-xs text-gray-400">
                {f.createdAt
                  ? new Date(f.createdAt).toLocaleString()
                  : ""}
              </div>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
