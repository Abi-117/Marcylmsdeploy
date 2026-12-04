import express from "express";

import Course from "../models/Course.js";

const router = express.Router();


// GET ALL COURSES

router.get("/", async (req, res) => {

  try {

    const courses = await Course.find();

    res.json(courses);

  } catch (error) {

    res.status(500).json({
      message: "Server Error",
    });

  }

});


// CREATE COURSE

// CREATE COURSE

router.post("/", async (req, res) => {
  try {
    const courseData = {
      ...req.body,
    };

    // Individual course = only 1 student
    if (courseData.classMode === "Individual") {
      courseData.maxStudents = 1;
    }

    const newCourse = new Course(courseData);

    await newCourse.save();

    res.json({
      message: "Course Added",
      course: newCourse,
    });
  } catch (error) {
    console.log(error);

    res.status(500).json({
      message: "Server Error",
    });
  }
});


// UPDATE COURSE
router.put("/:id", async (req, res) => {
  try {
    const updateData = { ...req.body };

    const course = await Course.findById(req.params.id);

    if (!course) {
      return res.status(404).json({
        message: "Course not found",
      });
    }

    // Update course details
    if (updateData.name !== undefined) {
      course.name = updateData.name;
    }

    if (updateData.category !== undefined) {
      course.category = updateData.category;
    }

    if (updateData.mainLevel !== undefined) {
      course.mainLevel = updateData.mainLevel;
    }

    if (updateData.grade !== undefined) {
      course.grade = updateData.grade;
    }

    if (updateData.description !== undefined) {
      course.description = updateData.description;
    }

    if (updateData.classMode !== undefined) {
      course.classMode = updateData.classMode;
    }

    if (updateData.maxStudents !== undefined) {
      course.maxStudents = updateData.maxStudents;
    }

    // Individual course = only 1 student
    if (course.classMode === "Individual") {
      course.maxStudents = 1;
    }

    // Sync Course Section Monthly Fee with Fee Management
    if (updateData.fee !== undefined) {
      const monthlyFee = Number(updateData.fee);

      if (!Number.isFinite(monthlyFee) || monthlyFee < 0) {
        return res.status(400).json({
          message: "Invalid monthly fee",
        });
      }

      // Keep legacy monthly fee updated
      course.fee = monthlyFee;

      // Preserve existing pricing values
      const pricing = course.pricing?.toObject
        ? course.pricing.toObject()
        : (course.pricing || {});

      pricing.INR = pricing.INR || {};
      pricing.INR[course.classMode] =
        pricing.INR[course.classMode] || {};

      // Update only INR + selected class mode + monthly
      pricing.INR[course.classMode].monthly = monthlyFee;

      course.pricing = pricing;
    }

    await course.save();

    res.json({
      message: "Course Updated Successfully",
      course,
    });

  } catch (error) {
    console.log("Update Course Error:", error);

    res.status(500).json({
      message: "Server Error",
    });
  }
});



// DELETE COURSE

router.delete("/:id", async (req, res) => {

  try {

    await Course.findByIdAndDelete(
      req.params.id
    );

    res.json({
      message: "Course Deleted",
    });

  } catch (error) {

    console.log(error);

    res.status(500).json({
      message: "Server Error",
    });

  }

});


export default router;