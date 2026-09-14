import { Request, Response, Router } from "express";

const router = Router();

router.get('/data', (req: Request, res: Response) => {
    res.status( 200).json({
        success: true,
        message: "Request successfully proxied to backend!",
        timeStamp: new Date().toISOString(),
    });
});

export default router;