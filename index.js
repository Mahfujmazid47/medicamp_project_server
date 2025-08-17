const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const admin = require("firebase-admin");


// Load .env
dotenv.config();

const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

// Initialize app
const app = express();
const port = process.env.PORT || 3000;

// Middlewares
app.use(cors());
app.use(express.json());




const serviceAccount = require("./firebase-admin-key.json");

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});




// MongoDB setup

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.ruwbgcs.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

async function run() {
    try {
        // Connect the client to the server	(optional starting in v4.7)
        // await client.connect();


        const verifyFirebaseToken = async (req, res, next) => {
            const authorization = req.headers.authorization;
            if (!authorization) {
                return res.status(401).send({ error: true, message: 'Unauthorized access' });
            }

            const token = authorization.split(' ')[1];

            try {
                const decoded = await admin.auth().verifyIdToken(token);
                req.decoded = decoded;
                next();
            } catch (error) {
                return res.status(401).send({ error: true, message: 'Invalid Token' });
            }
        };



        const verifyEmailMatch = (req, res, next) => {
            const decoded = req.decoded;
            const userEmail = req.query.email || req.body.email;

            console.log("Middleware: Decoded email:", decoded.email);
            console.log("Middleware: Body email:", userEmail);

            if (!decoded || !decoded.email || decoded.email !== userEmail) {
                return res.status(403).send({ message: 'Forbidden - Email mismatch' });
            }

            next();
        };


        // 🛡️ Organizer Role Verification Middleware
        const verifyOrganizer = async (req, res, next) => {
            try {
                const userEmail = req.decoded?.email;

                if (!userEmail) {
                    return res.status(401).send({ message: 'Unauthorized: No decoded email found.' });
                }

                const user = await usersCollection.findOne({ email: userEmail });

                if (!user || user.role !== 'organizer') {
                    return res.status(403).send({ message: 'Forbidden: Organizer access only.' });
                }

                next();
            } catch (error) {
                console.error('Error verifying organizer role:', error);
                res.status(500).send({ message: 'Internal Server Error' });
            }
        };



        // all collections
        const database = client.db("mediCampDB");
        const usersCollection = database.collection('users');
        const campsCollection = database.collection('camps');
        const registrationsCollection = database.collection('registrations');
        const feedbackCollection = database.collection('feedbacks');
        const paymentCollection = database.collection('payments')


        // User related APIs
        app.get('/users', async (req, res) => {
            const result = await usersCollection.find().toArray();
            res.send(result)
        })

        app.get('/users/update-profile', async (req, res) => {
            const result = await usersCollection.find().toArray();
            res.send(result)
        });


        // 🔐 Secure route with verifyJWT (optional but recommended)
        app.get('/users/:email/role', async (req, res) => {
            const email = req.params.email;

            try {
                const user = await usersCollection.findOne({ email });

                if (!user) {
                    return res.status(404).send({ message: 'User not found', role: 'participant' });
                }

                res.send({ role: user.role || 'participant' }); // default fallback
            } catch (error) {
                res.status(500).send({ message: 'Internal server error', error });
            }
        });



        // Post new Participant if not exist 
        app.post('/users', async (req, res) => {
            const userInfo = req.body;

            if (!userInfo?.email) {
                return res.status(400).send({ message: "Email is required" });
            }

            try {
                const result = await usersCollection.updateOne(
                    { email: userInfo.email },
                    { $setOnInsert: userInfo },
                    { upsert: true }
                );
                console.log(result)
                res.send(result);
            } catch (error) {
                console.error("Error inserting user:", error);
                res.status(500).send({ message: "Internal Server Error" });
            }
        });


        // PUT /users/update-profile
        app.put('/users/update-profile', verifyFirebaseToken, verifyEmailMatch, async (req, res) => {
            const updatedInfo = req.body;

            if (!updatedInfo?.email) {
                return res.status(400).send({ message: "Email is required" });
            }

            try {
                const filter = { email: updatedInfo.email };
                const updateDoc = {
                    $set: {
                        name: updatedInfo.name,
                        photoURL: updatedInfo.photoURL,
                        phone: updatedInfo.phone,
                        updated_at: new Date().toISOString()
                    }
                };

                // ✅ Update in MongoDB
                const dbResult = await usersCollection.updateOne(filter, updateDoc, { upsert: false });

                const queryFeedback = { participantEmail: updatedInfo.email };
                const updateDocFeedback = {
                    $set: {
                        participantName: updatedInfo.name,
                        participantPhoto: updatedInfo.photoURL,
                    }
                };

                // Update in Feedback DB
                // ✅ Update in MongoDB
                // const resultFeedback = await feedbackCollection.updateOne(queryFeedback, updateDocFeedback, { upsert: false });



                // // ✅ Update in Firebase Auth
                // await admin.auth().updateUser(req.decoded.uid, {
                //     displayName: updatedInfo.name,
                //     photoURL: updatedInfo.photoURL
                // });

                if (dbResult.modifiedCount > 0 || resultFeedback.modifiedCount > 0) {
                    res.send({ success: true, message: "Profile updated in DB and Firebase", result: dbResult });
                } else {
                    res.send({ success: false, message: "No DB changes made or user not found", result: dbResult });
                }
            } catch (error) {
                console.error("Error updating user profile:", error);
                res.status(500).send({ message: "Internal Server Error" });
            }
        });


        // ⛺🏕️Camps APIs
        app.get('/organizer-camps',verifyFirebaseToken, verifyEmailMatch, verifyOrganizer, async (req, res) => {
            const email = req.query.email;
            if (!email) return res.status(400).send({ message: 'Email is required' });

            try {
                const result = await campsCollection.find({ email: email }).toArray();
                res.send(result);
            } catch (error) {
                console.error("Error getting camps:", error);
                res.status(500).send({ message: "Internal Server Error" });
            }
        });


        // Show all camps (for Available Camps page)
        app.get('/camps', async (req, res) => {
            try {
                const result = await campsCollection.find().toArray();
                res.send(result);
            } catch (error) {
                console.error("Error getting camps:", error);
                res.status(500).send({ message: "Internal Server Error" });
            }
        });



        app.get('/camps/:campId', async (req, res) => {
            const { campId } = req.params;

            try {
                const result = await campsCollection.findOne({ _id: new ObjectId(campId) });

                if (!result) {
                    return res.status(404).send({ message: "Camp not found" });
                }

                res.send(result);
            } catch (error) {
                console.error("Error fetching camp by ID:", error);
                res.status(500).send({ message: "Internal Server Error" });
            }
        });



        // Add to your existing server file
        app.post('/camps', verifyFirebaseToken, verifyEmailMatch, async (req, res) => {
            const campData = req.body;
            console.log("Received Camp Data:", campData);

            if (!campData?.campName || !campData?.image || !campData?.date || !campData?.location) {
                return res.status(400).send({ message: "All required fields must be provided" });
            }

            try {
                const result = await campsCollection.insertOne({
                    ...campData,
                    participantCount: 0, // default
                    created_at: new Date().toISOString()
                });

                res.send(result);
            } catch (error) {
                console.error("Error adding camp:", error);
                res.status(500).send({ message: "Internal Server Error" });
            }
        });


        // Update camp by ID:
        app.put('/update-camp/:campId', verifyFirebaseToken, verifyEmailMatch, async (req, res) => {
            const { campId } = req.params;
            const updatedData = req.body;
            console.log("Backend: Received PUT request for campId:", campId); // Add this
            console.log("Backend: Received updatedData:", updatedData); // Add this
            try {
                const result = await campsCollection.updateOne(
                    { _id: new ObjectId(campId) },
                    { $set: updatedData }
                );
                console.log("Backend: MongoDB update result:", result); // Add this
                res.send(result);
            } catch (error) {
                console.error("Error updating camp:", error);
                res.status(500).send({ message: "Internal Server Error" });
            }
        });


        // Delete camp by ID:
        app.delete('/delete-camp/:campId',verifyFirebaseToken,verifyOrganizer, async (req, res) => {
            const { campId } = req.params;

            try {
                const result = await campsCollection.deleteOne({ _id: new ObjectId(campId) });
                res.send(result);
            } catch (error) {
                console.error("Error deleting camp:", error);
                res.status(500).send({ message: "Internal Server Error" });
            }
        });



        // Registrations APIs 
        // ✅ Save participant registration
        app.post('/register-camp', async (req, res) => {
            const registrationData = req.body;

            try {
                const result = await registrationsCollection.insertOne(registrationData);
                res.send({ success: true, message: 'Camp registration successful', result });
            } catch (error) {
                console.error("Error saving registration:", error);
                res.status(500).send({ success: false, message: 'Failed to register for camp' });
            }
        });




        // ✅ Increment participant count
        app.patch('/camps/increment/:campId', async (req, res) => {
            const { campId } = req.params;

            try {
                const camp = await campsCollection.findOne({ _id: new ObjectId(campId) });

                if (!camp) {
                    return res.status(404).send({ success: false, message: "Camp not found" });
                }

                const numberParticipantCount = parseInt(camp.participantCount);

                const updatedDoc = {
                    $set: {
                        participantCount: numberParticipantCount + 1
                    }
                };

                const result = await campsCollection.updateOne(
                    { _id: new ObjectId(campId) },
                    updatedDoc
                );

                res.send({ success: true, message: "Participant count incremented", result });
            } catch (error) {
                console.error("Error incrementing participant count:", error);
                res.status(500).send({ success: false, message: "Failed to increment participant count" });
            }
        });


        // ✅ Decrement participant count
        app.patch('/camps/decrement/:campId', async (req, res) => {
            const { campId } = req.params;

            try {
                const camp = await campsCollection.findOne({ _id: new ObjectId(campId) });

                if (!camp) {
                    return res.status(404).send({ success: false, message: "Camp not found" });
                }

                const currentCount = parseInt(camp.participantCount);

                if (currentCount <= 0) {
                    return res.status(400).send({ success: false, message: "Participant count already zero" });
                }

                const updatedDoc = {
                    $set: {
                        participantCount: currentCount - 1
                    }
                };

                const result = await campsCollection.updateOne(
                    { _id: new ObjectId(campId) },
                    updatedDoc
                );

                res.send({ success: true, message: "Participant count decremented", result });
            } catch (error) {
                console.error("Error decrementing participant count:", error);
                res.status(500).send({ success: false, message: "Failed to decrement participant count" });
            }
        });


        // Get Registered camps data
        app.get('/register-camp',verifyFirebaseToken, async (req, res) => {
            const { email, role } = req.query;

            if (!email || !role) {
                return res.status(400).send({ message: 'Email and role are required' });
            }

            let filter = {};
            if (role === 'participant') {
                filter = { participantEmail: email };
            } else if (role === 'organizer') {
                verifyOrganizer();
                filter = { organizer_email: email };
            } else {
                return res.status(400).send({ message: 'Invalid role' });
            }

            const result = await registrationsCollection.find(filter).toArray();
            res.send(result);
        });





        //Cancel Camp Before Payment
        app.delete('/register-camp/:id', async (req, res) => {
            const { id } = req.params;
            const result = await registrationsCollection.deleteOne({ _id: new ObjectId(id), payment_status: 'unpaid' });
            res.send(result);
        });



        //Update Confirmation Status (Organizer approval system, later)
        app.patch('/confirm-camp/:id', async (req, res) => {
            const { id } = req.params;
            const result = await registrationsCollection.updateOne(
                { _id: new ObjectId(id) },
                { $set: { confirmation_status: 'confirmed' } }
            );
            res.send(result);
        });


        //Feedback Submit API
        app.post('/feedback',verifyFirebaseToken, async (req, res) => {
            const feedbackData = req.body;
            const result = await feedbackCollection.insertOne(feedbackData);
            res.send(result);
        });

        // get all feedbacks 
        app.get('/feedback', async (req, res) => {
            const result = await feedbackCollection.find().toArray();
            res.send(result);
        });


        // Payment Related APIs

        // Create Payment Intent
        app.post('/create-payment-intent', async (req, res) => {
            const { campFees } = req.body;
            const amount = parseInt(campFees) * 100;

            try {
                const paymentIntent = await stripe.paymentIntents.create({
                    amount,
                    currency: 'usd',
                    payment_method_types: ['card'],
                });

                res.send({
                    clientSecret: paymentIntent.client_secret,
                });
            } catch (error) {
                console.error('Payment intent error:', error);
                res.status(500).send({ error: 'Payment intent failed' });
            }
        });

        // Payment Success Handling
        app.post('/payment-success',verifyFirebaseToken, async (req, res) => {
            const paymentData = req.body;

            const result = await paymentCollection.insertOne(paymentData);

            // Update registration
            const registrationUpdate = await registrationsCollection.updateOne(
                { _id: new ObjectId(paymentData.registrationId) },
                {
                    $set: {
                        payment_status: 'paid',
                        confirmation_status: 'confirmed',
                    },
                }
            );

            res.send({ inserted: result.insertedId, updated: registrationUpdate.modifiedCount });
        });


        app.get('/payment-success', verifyFirebaseToken, verifyEmailMatch, async (req, res) => {
            const email = req.query.email;
            if (!email) return res.status(400).send({ message: 'Email required' });

            const result = await paymentCollection.find({ participantEmail: email }).toArray();
            res.send(result);
        })









        // Send a ping to confirm a successful connection
        // await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {
        // Ensures that the client will close when you finish/error
        // await client.close();
    }
}
run().catch(console.dir);





app.get('/', (req, res) => {
    res.send('MediCamp Server is Running...');
});

app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
});