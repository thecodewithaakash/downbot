import mongoose from "mongoose";


const contextSchema = new mongoose.Schema({
    // context: {
    //     type: String,
    //     required: true
    // },

    // i think "context" should be an object instead of a string, so that we can store multiple key-value pairs in the context
    context: {
        type: mongoose.Schema.Types.Mixed,
        required: true
    },
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    }
}, {
    timestamps: true
});

const Context = mongoose.model("Context", contextSchema);
export default Context;


