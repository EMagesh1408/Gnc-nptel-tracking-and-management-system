const mongoose = require("mongoose");

// A grade added by a user on top of the built-in ones (Elite+Gold, Elite, Successfully Completed, No Certificate),
// for example "Elite+Silver". Shared by everyone, so a grade added once appears in every Grade dropdown.
const gradeOptionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    nameKey: { type: String, required: true, unique: true }, // lower-case, so "elite+silver" and "Elite+Silver" are one grade
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("GradeOption", gradeOptionSchema);
