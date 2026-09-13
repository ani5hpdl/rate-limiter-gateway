import { Request, Response, Router } from "express";

const router = Router();

router.get('/data', (req: Request, res: Response) => {
    res.status( 200).json({
        sucess: true,
        message: "Request Sucessfully proxied to backend!",
        timeStamp: new Date().toISOString(),
    });
});

export default router;