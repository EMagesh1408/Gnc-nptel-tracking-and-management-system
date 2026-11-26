const express = require("express");
const GradeOption = require("../models/GradeOption");
const Student = require("../models/Student");
const { protect, authorize } = require("../middleware/authMiddleware");
const { sendError } = require("../utils/errors");
const { str } = require("../utils/query");

const router = express.Router();
router.use(protect);

// Built-in grades, in the order they are shown. "No Certificate" is for a student who attended the exam but did not qualify.
const BUILT_IN = ["Elite+Gold", "Elite", "Successfully Completed", "No Certificate"];
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 +&.,'()/-]{1,39}$/;

// GET /api/grades  (everyone signed in) -> [{ id?, name, custom }]
router.get("/", async (req, res) => {
  try {
    const custom = await GradeOption.find().sort({ name: 1 }).lean();
    res.json([
      ...BUILT_IN.map((name) => ({ name, custom: false })),
      ...custom.map((g) => ({ id: String(g._id), name: g.name, custom: true, mine: String(g.createdBy) === String(req.user._id) })),
    ]);
  } catch (err) {
    sendError(err, res);
  }
});

// POST /api/grades   body: { name }   (Staff, HOD, Admin)
router.post("/", authorize("staff", "hod", "admin"), async (req, res) => {
  try {
    const name = str(req.body.name, 40).replace(/\s+/g, " ");
    if (!NAME_RE.test(name)) return res.status(400).json({ message: "Enter a grade of 2-40 characters (letters, numbers, spaces, + & . , ' ( ) / -)" });
    if (BUILT_IN.some((b) => b.toLowerCase() === name.toLowerCase())) return res.status(409).json({ message: `"${name}" is already in the list` });
    const created = await GradeOption.create({ name, nameKey: name.toLowerCase(), createdBy: req.user._id });
    res.status(201).json({ id: String(created._id), name: created.name, custom: true, mine: true });
  } catch (err) {
    if (err?.code === 11000) return res.status(409).json({ message: "That grade is already in the list" });
    sendError(err, res);
  }
});

// DELETE /api/grades/:id  -- the person who added it, or the Admin; only while no course record uses it
router.delete("/:id", authorize("staff", "hod", "admin"), async (req, res) => {
  try {
    const g = await GradeOption.findById(req.params.id);
    if (!g) return res.status(404).json({ message: "Grade not found" });
    if (req.user.role !== "admin" && String(g.createdBy) !== String(req.user._id)) {
      return res.status(403).json({ message: "Only the person who added this grade (or the Admin) can remove it" });
    }
    const inUse = await Student.countDocuments({ "nptelRecords.grade": g.name });
    if (inUse) return res.status(409).json({ message: `Cannot remove "${g.name}": ${inUse} student${inUse !== 1 ? "s use" : " uses"} it` });
    await g.deleteOne();
    res.json({ message: "Grade removed" });
  } catch (err) {
    sendError(err, res);
  }
});

module.exports = router;
