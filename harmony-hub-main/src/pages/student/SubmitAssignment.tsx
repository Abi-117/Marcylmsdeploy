import { useState } from "react";
import axios from "axios";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FileUp, CheckCircle2, Loader2, Video, FileText } from "lucide-react";

const API = import.meta.env.VITE_API_BASE_URL || "https://marcylmsdeploy-2.onrender.com/api";
const CLOUD_NAME = "dza8um2ng";
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "application/pdf", "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/quicktime",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

type Props = { assignment: any; studentId: string; onSubmitted?: () => void };

export default function SubmitAssignment({ assignment, onSubmitted }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const auth = JSON.parse(localStorage.getItem("ms-auth") || "{}");
  const token = auth?.state?.token || localStorage.getItem("token");

  if (!assignment?._id) return <div className="border rounded-xl p-4 text-sm text-muted-foreground">Assignment not found</div>;

  const uploadFile = async (selectedFile: File) => {
    const isVideo = selectedFile.type.startsWith("video/");
    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("upload_preset", "marcy_unsigned");
    const resourceType = isVideo ? "video" : "image";
    const response = await axios.post(
      `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/${resourceType}/upload`,
      formData,
      { headers: { "Content-Type": "multipart/form-data" } }
    );
    if (!response.data?.secure_url) throw new Error("Cloudinary did not return a secure file URL.");
    return response.data.secure_url;
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] || null;
    if (!selected) return;
    if (!ALLOWED_MIME.has(selected.type)) {
      alert("Allowed files: PDF, JPG, PNG, WEBP, MP4, MOV, DOC, DOCX, PPT and PPTX.");
      event.target.value = "";
      return;
    }
    if (selected.size > MAX_FILE_BYTES) {
      alert("Please upload a file smaller than 100 MB.");
      event.target.value = "";
      return;
    }
    setFile(selected);
  };

  const submit = async () => {
    if (!file) return alert("Please select a file.");
    if (!token) return alert("Please log in again.");
    try {
      setLoading(true);
      const fileUrl = await uploadFile(file);
      await axios.post(`${API}/assignments/submit`, {
        assignmentId: assignment._id,
        fileUrl,
      }, { headers: { Authorization: `Bearer ${token}` } });
      alert("Assignment submitted successfully.");
      setFile(null);
      onSubmitted?.();
    } catch (error: any) {
      alert(error?.response?.data?.message || error?.message || "Assignment upload failed.");
    } finally {
      setLoading(false);
    }
  };

  const isVideo = file?.type.startsWith("video/");
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">Upload Assignment</div>
        <Badge className={assignment.status === "Reviewed" ? "bg-green-100 text-green-700" : assignment.status === "Submitted" ? "bg-yellow-100 text-yellow-700" : "bg-gray-100 text-gray-700"}>
          {assignment.status || "Pending"}
        </Badge>
      </div>
      <div className="font-medium">{assignment.title}</div>
      <div className="space-y-2">
        <label className="text-sm font-medium">Upload File / Video / PDF</label>
        <Input type="file" accept="video/mp4,video/quicktime,application/pdf,image/jpeg,image/png,image/webp,.doc,.docx,.ppt,.pptx" onChange={handleFileChange} />
        {file && <div className="rounded-xl border p-3">
          <div className="flex items-center gap-2 text-sm text-green-600">
            {isVideo ? <Video className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
            <CheckCircle2 className="h-4 w-4" /><span className="truncate">{file.name}</span>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">{(file.size / (1024 * 1024)).toFixed(2)} MB · {file.type}</div>
        </div>}
      </div>
      <Button onClick={submit} disabled={loading || !file} className="w-full">
        {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Uploading...</> : <><FileUp className="mr-2 h-4 w-4" />Submit Assignment</>}
      </Button>
    </div>
  );
}
