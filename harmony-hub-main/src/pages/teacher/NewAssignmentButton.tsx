
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

import { Input } from "@/components/ui/input";
import axios from "axios";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const API = "https://marcylmsdeploy-2.onrender.com/api";

function NewAssignmentButton({ onRefresh }: any) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [students, setStudents] = useState<any[]>([]);
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchingStudents, setFetchingStudents] = useState(false);

  // =========================
  // GET AUTH TOKEN
  // =========================
  const getAuth = () => {
    const authData = JSON.parse(
      localStorage.getItem("ms-auth") || "{}"
    );

    const token =
      authData?.state?.token ||
      authData?.token ||
      authData?.state?.user?.token ||
      localStorage.getItem("token");

    if (!token) {
      throw new Error("Authentication token missing. Please login again.");
    }

    return {
      Authorization: `Bearer ${token}`,
    };
  };

  // =========================
  // FETCH STUDENTS
  // =========================
  const fetchStudents = async () => {
    try {
      setFetchingStudents(true);

      const headers = getAuth();

      const res = await axios.get(
        `${API}/assignments/admin/students`,
        { headers }
      );

      setStudents(Array.isArray(res.data) ? res.data : []);
    } catch (err: any) {
      console.error(
        "FETCH STUDENTS ERROR:",
        err.response?.status,
        err.response?.data || err.message
      );

      alert(
        err.response?.data?.message ||
        err.message ||
        "Unable to load students"
      );
    } finally {
      setFetchingStudents(false);
    }
  };

  useEffect(() => {
    fetchStudents();
  }, []);

  // =========================
  // TOGGLE STUDENT
  // =========================
  const toggleStudent = (id: string) => {
    setSelectedStudents((prev) =>
      prev.includes(id)
        ? prev.filter((s) => s !== id)
        : [...prev, id]
    );
  };

  // =========================
  // CREATE ASSIGNMENT
  // =========================
  const createAssignment = async () => {
    if (loading) return;

    if (!title.trim()) {
      alert("Please enter assignment title");
      return;
    }

    if (selectedStudents.length === 0) {
      alert("Please select at least one student");
      return;
    }

    try {
      setLoading(true);

      const headers = getAuth();

      const response = await axios.post(
        `${API}/assignments/create`,
        {
          title: title.trim(),
          due,
          studentIds: selectedStudents,
        },
        { headers }
      );

      alert(
        response.data?.message ||
        "Assignment created successfully"
      );

      setTitle("");
      setDue("");
      setSelectedStudents([]);

      await fetchStudents();
      onRefresh?.();
    } catch (err: any) {
      console.error(
        "CREATE ASSIGNMENT ERROR:",
        err.response?.status,
        err.response?.data || err.message
      );

      alert(
        err.response?.data?.message ||
        err.message ||
        "Create failed"
      );
    } finally {
      setLoading(false);
    }
  };

  // =========================
  // UI
  // =========================
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button className="bg-gold text-black">
          + New Assignment
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create Assignment</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          {/* TITLE */}
          <Input
            placeholder="Assignment Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          {/* STUDENTS */}
          <div className="border rounded-md p-3 max-h-48 overflow-y-auto">
            <h3 className="text-sm font-medium mb-2">
              Select Students
            </h3>

            {fetchingStudents ? (
              <p className="text-sm text-muted-foreground">
                Loading students...
              </p>
            ) : students.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No students found
              </p>
            ) : (
              students.map((s) => (
                <label
                  key={s._id}
                  className="flex items-center gap-2 py-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedStudents.includes(s._id)}
                    onChange={() => toggleStudent(s._id)}
                  />

                  <span className="text-sm">
                    {s.name}
                  </span>
                </label>
              ))
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Selected students: {selectedStudents.length}
          </p>

          {/* DUE DATE */}
          <Input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />

          {/* SUBMIT */}
          <Button
            onClick={createAssignment}
            disabled={
              loading ||
              fetchingStudents ||
              students.length === 0
            }
            className="w-full"
          >
            {loading ? "Creating..." : "Create Assignment"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default NewAssignmentButton;
