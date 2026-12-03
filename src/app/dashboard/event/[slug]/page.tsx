import styles from "./EventDetails.module.css";
import {Information} from "@/components/dashboard/event/Information";

export default async function EventPage({params}: { params: Promise<{ slug: string }> }) {



    return <main>
        <div className={styles.information_container}>
            <Information params={params}></Information>
        </div>
    </main>
}

