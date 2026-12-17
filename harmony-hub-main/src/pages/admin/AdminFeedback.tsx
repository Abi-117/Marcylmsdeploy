
import { useEffect, useState } from "react";
import axios from "axios";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

const API = "https://marcylmsdeploy-2.onrender.com/api";

export default function AdminFeedback() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const getToken = () => {
    const auth = JSON.parse(
      localStorage.getItem("ms-auth") || "{}"
    );

    return (
      auth?.state?.token ||
      auth?.token ||
      auth?.state?.user?.token ||
      localStorage.getItem("token")
    );
  };

  const fetchData = async () => {
    const token = getToken();

    if (!token) {
      setError("Login session missing. Please login again.");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError("");

      const res = await axios.get(
        `${API}/feedback/all`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      setData(
        Array.isArray(res.data) ? res.data : []
      );
    } catch (err: any) {
      console.error(
        "ADMIN MESSAGES ERROR:",
        err.response?.data || err.message
      );

      setError(
        err.response?.data?.message ||
        "Unable to load student messages."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">
            Student Messages
          </h2>
          <p className="text-sm text-muted-foreground">
            View messages from all students
          </p>
        </div>

        <Button variant="outline" onClick={fetchData}>
          Refresh
        </Button>
      </div>

      {loading ? (
        <p className="text-muted-foreground">
          Loading messages...
        </p>
      ) : error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : data.length === 0 ? (
        <div className="border rounded-xl p-8 text-center text-muted-foreground">
          No student messages available.
        </div>
      ) : (
        data.map((f: any) => (
          <Card key={f._id} className="rounded-xl">
            <CardContent className="p-4 space-y-3">
              <div>
                <div className="font-semibold">
                  👤 Student: {f.studentId?.name || "Unknown"}
                </div>

                <div className="text-sm text-muted-foreground">
                  {f.studentId?.email}
                </div>
              </div>

              <div>
                <div className="text-sm font-medium">
                  Teacher: {f.teacherId?.name || "Unknown"}
                </div>
              </div>

              <div className="p-3 bg-gray-50 rounded-lg text-gray-800 whitespace-pre-wrap">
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
