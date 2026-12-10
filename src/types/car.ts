// Car API candidate shape (จาก POST /api/public/cars/search)
// ดู memory: car-api-contract
export type CarCandidate = {
    carId: string;
    saleStatusId?: number | null;
    saleStatusName?: string | null;
    title: string;
    price: number;
    year: number;
    mileageKm: number;
    bodyType: string;
    brand: string;
    model: string;
    fuel: string;
    transmission: string;
    location: string;
    dealerId: string;
    features: string[];
    highlights: string[];
};

export type CarSearchResponse = {
    traceId: string;
    sessionId: string;
    candidates: CarCandidate[];
};
